import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import type { CitaPolitica, FragmentoPolitica, PoliticaCorpus, PoliticaCorpusEntry } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const corpus: PoliticaCorpus = JSON.parse(
  fs.readFileSync(path.join(__dirname, "data", "politicas.json"), "utf-8")
);

// Vista plana de reglas + excepciones, para retrieval y verificacion de
// citas (G1): ambas son citables por el LLM, sin importar si son
// "deterministica" o "semantica" -- esa distincion solo le importa al
// motor de reglas, no a busqueda ni a verificacion de citas.
const todasLasPoliticas = [...corpus.reglas, ...corpus.excepciones];

// ---------------------------------------------------------------------------
// Estrategia de acceso al corpus (5.3.2): busqueda SEMANTICA por embeddings
// (gemini-embedding-001) sobre el corpus completo, cargado en memoria.
//
// Se probo primero una version puramente lexica (por palabras clave, ver
// buscarPoliticaLexica abajo, que se conserva para comparacion). Fallaba en
// casos reales del set de evaluacion: el agente citaba POL-2.3 en vez de
// POL-3.4 al rechazar por score de historial bajo, porque la consulta
// "score bajo" no comparte palabras literales con el texto de POL-3.4
// ("score de historial... por debajo de 40 puntos"). Con embeddings, la
// similitud de significado (no de palabras) resuelve ese caso.
//
// Por que NO se usa un indice HNSW/IVFFlat: esos indices son para busqueda
// aproximada sobre millones de vectores. A 28 politicas, comparar la
// consulta contra las 28 por fuerza bruta (similitud coseno) es mas rapido
// que construir cualquier indice, y "aproximado" no aporta nada a este
// tamaño -- se puede hacer busqueda EXACTA sobre todo el corpus en cada
// llamada. Si el corpus creciera a 500+ politicas o cambiara semanalmente,
// ahi si valdria la pena reindexar con pgvector/sqlite-vec y considerar
// HNSW; ver README para el detalle de esa comparacion.
// ---------------------------------------------------------------------------

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const MODELO_EMBEDDING = "gemini-embedding-001";

function textoParaEmbeder(p: PoliticaCorpusEntry): string {
  return `${p.seccion}. Categoria: ${p.categoria}. ${p.texto}`;
}

// Cache en memoria de los embeddings del corpus: se calculan UNA vez (todas
// las politicas en una sola llamada batch) la primera vez que se necesitan,
// y se reutilizan en cada busqueda subsiguiente dentro del proceso.
let embeddingsCorpusPromise: Promise<number[][]> | null = null;
function obtenerEmbeddingsCorpus(): Promise<number[][]> {
  if (!embeddingsCorpusPromise) {
    embeddingsCorpusPromise = ai.models
      .embedContent({
        model: MODELO_EMBEDDING,
        contents: todasLasPoliticas.map(textoParaEmbeder),
      })
      .then((r) => (r.embeddings ?? []).map((e) => e.values ?? []));
  }
  return embeddingsCorpusPromise;
}

function similitudCoseno(a: number[], b: number[]): number {
  let punto = 0;
  let normaA = 0;
  let normaB = 0;
  for (let i = 0; i < a.length; i++) {
    punto += a[i] * b[i];
    normaA += a[i] * a[i];
    normaB += b[i] * b[i];
  }
  if (normaA === 0 || normaB === 0) return 0;
  return punto / (Math.sqrt(normaA) * Math.sqrt(normaB));
}

const UMBRAL_SIMILITUD_MINIMA = 0.5;

export async function buscarPoliticaSemantica(consulta: string, topK = 5): Promise<FragmentoPolitica[]> {
  const [embeddingsCorpus, respuestaConsulta] = await Promise.all([
    obtenerEmbeddingsCorpus(),
    ai.models.embedContent({ model: MODELO_EMBEDDING, contents: consulta }),
  ]);
  const embeddingConsulta = respuestaConsulta.embeddings?.[0]?.values ?? [];

  const puntuadas = todasLasPoliticas.map((p, i) => ({
    politica: p,
    puntaje: similitudCoseno(embeddingConsulta, embeddingsCorpus[i] ?? []),
  }));

  puntuadas.sort((a, b) => b.puntaje - a.puntaje);

  // Si nada supera el umbral minimo de similitud, no inventamos resultados:
  // el agente debe escalar por ausencia de politica aplicable.
  return puntuadas
    .filter((s) => s.puntaje >= UMBRAL_SIMILITUD_MINIMA)
    .slice(0, topK)
    .map((s) => ({
      id_politica: s.politica.id,
      seccion: s.politica.seccion,
      texto_literal: s.politica.texto,
      categoria: s.politica.categoria,
      severidad: s.politica.severidad,
    }));
}

// ---------------------------------------------------------------------------
// Version lexica (busqueda por palabras clave), conservada para comparacion
// directa contra la version semantica -- ver server/src/eval/comparar-retrieval.ts.
// ---------------------------------------------------------------------------
const STOPWORDS = new Set(["de", "la", "el", "en", "y", "a", "no", "que", "por", "para", "del", "un", "una", "con", "su", "al", "sera"]);

function tokenize(texto: string): string[] {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita acentos
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export function buscarPoliticaLexica(consulta: string, topK = 5): FragmentoPolitica[] {
  const consultaTokens = tokenize(consulta);

  const puntuadas = todasLasPoliticas.map((p) => {
    const textoTokens = tokenize(`${p.categoria} ${p.seccion} ${p.texto}`);
    let puntaje = 0;
    for (const t of consultaTokens) {
      if (textoTokens.includes(t)) puntaje += 1;
      if (tokenize(p.categoria).includes(t)) puntaje += 2; // boost por categoria
    }
    return { politica: p, puntaje };
  });

  puntuadas.sort((a, b) => b.puntaje - a.puntaje);

  return puntuadas
    .filter((s) => s.puntaje > 0)
    .slice(0, topK)
    .map((s) => ({
      id_politica: s.politica.id,
      seccion: s.politica.seccion,
      texto_literal: s.politica.texto,
      categoria: s.politica.categoria,
      severidad: s.politica.severidad,
    }));
}

/** Guardarrail G1: la cita debe existir literalmente en el corpus. */
export function citaEsVerificable(cita: CitaPolitica): boolean {
  const politica = todasLasPoliticas.find((p) => p.id === cita.id_politica);
  if (!politica) return false;
  return politica.seccion === cita.seccion && politica.texto === cita.texto_literal;
}

export function getPoliticaPorId(id: string) {
  return todasLasPoliticas.find((p) => p.id === id) ?? null;
}
