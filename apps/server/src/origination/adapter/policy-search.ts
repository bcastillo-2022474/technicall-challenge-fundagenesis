import type { GoogleGenAI } from "@google/genai";
import type { CitaPolitica, FragmentoPolitica, PoliticaCorpus, PoliticaCorpusEntry } from "@origination/contract";

// Corpus access strategy (5.3.2): SEMANTIC search via embeddings
// (gemini-embedding-001) over the full corpus, loaded in memory. Brute-force
// cosine similarity over ~27 entries beats building an ANN index (HNSW/
// IVFFlat) at this scale -- exact search over the whole corpus on every call
// is faster than any index at this size. Would reconsider at 500+ policies
// or weekly corpus churn (see README).
const EMBEDDING_MODEL = "gemini-embedding-001";
const MIN_SIMILARITY_THRESHOLD = 0.5;

function textToEmbed(p: PoliticaCorpusEntry): string {
  return `${p.seccion}. Categoria: ${p.categoria}. ${p.texto}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function initPolicySearch(deps: { ai: GoogleGenAI; corpus: PoliticaCorpus }) {
  const allPolicies = [...deps.corpus.reglas, ...deps.corpus.excepciones];

  let corpusEmbeddingsPromise: Promise<number[][]> | null = null;
  function getCorpusEmbeddings(): Promise<number[][]> {
    if (!corpusEmbeddingsPromise) {
      corpusEmbeddingsPromise = deps.ai.models
        .embedContent({ model: EMBEDDING_MODEL, contents: allPolicies.map(textToEmbed) })
        .then((r) => (r.embeddings ?? []).map((e) => e.values ?? []));
    }
    return corpusEmbeddingsPromise;
  }

  return {
    async search(query: string, topK = 5): Promise<FragmentoPolitica[]> {
      const [corpusEmbeddings, queryResponse] = await Promise.all([
        getCorpusEmbeddings(),
        deps.ai.models.embedContent({ model: EMBEDDING_MODEL, contents: query }),
      ]);
      const queryEmbedding = queryResponse.embeddings?.[0]?.values ?? [];

      const scored = allPolicies.map((p, i) => ({
        policy: p,
        score: cosineSimilarity(queryEmbedding, corpusEmbeddings[i] ?? []),
      }));
      scored.sort((a, b) => b.score - a.score);

      return scored
        .filter((s) => s.score >= MIN_SIMILARITY_THRESHOLD)
        .slice(0, topK)
        .map((s) => ({
          id_politica: s.policy.id,
          seccion: s.policy.seccion,
          texto_literal: s.policy.texto,
          categoria: s.policy.categoria,
          severidad: s.policy.severidad,
        }));
    },
  };
}

export type PolicySearch = ReturnType<typeof initPolicySearch>;

/** Guardrail G1: the citation must exist verbatim in the corpus. */
export function citaEsVerificable(corpus: PoliticaCorpus, cita: CitaPolitica): boolean {
  const allPolicies = [...corpus.reglas, ...corpus.excepciones];
  const policy = allPolicies.find((p) => p.id === cita.id_politica);
  if (!policy) return false;
  return policy.seccion === cita.seccion && policy.texto === cita.texto_literal;
}
