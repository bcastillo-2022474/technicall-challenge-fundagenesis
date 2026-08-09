import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CitaPolitica, FragmentoPolitica, PoliticaCorpus } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const corpus: PoliticaCorpus = JSON.parse(
  fs.readFileSync(path.join(__dirname, "data", "politicas.json"), "utf-8")
);

// ---------------------------------------------------------------------------
// Estrategia de acceso al corpus (5.3.2): corpus completo en memoria +
// busqueda lexica por palabras clave (sin vector store). A 28 politicas el
// corpus completo cabe en ~2-3k tokens, asi que un vector store agrega
// complejidad de infraestructura sin beneficio real a este tamaño. Ver
// README para la comparacion a 500 politicas / corpus que cambia semanal.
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

export function buscarPolitica(consulta: string, topK = 5): FragmentoPolitica[] {
  const consultaTokens = tokenize(consulta);

  const puntuadas = corpus.politicas.map((p) => {
    const textoTokens = tokenize(`${p.categoria} ${p.seccion} ${p.texto}`);
    let puntaje = 0;
    for (const t of consultaTokens) {
      if (textoTokens.includes(t)) puntaje += 1;
      if (tokenize(p.categoria).includes(t)) puntaje += 2; // boost por categoria
    }
    return { politica: p, puntaje };
  });

  puntuadas.sort((a, b) => b.puntaje - a.puntaje);

  // Si nada matcheo, no inventamos resultados: el agente debe escalar por
  // ausencia de politica aplicable (ver caso de evaluacion de escalamiento).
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
  const politica = corpus.politicas.find((p) => p.id === cita.id_politica);
  if (!politica) return false;
  return politica.seccion === cita.seccion && politica.texto === cita.texto_literal;
}

export function getPoliticaPorId(id: string) {
  return corpus.politicas.find((p) => p.id === id) ?? null;
}
