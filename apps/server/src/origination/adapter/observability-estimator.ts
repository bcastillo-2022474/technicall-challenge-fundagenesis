// Heuristic token/cost estimator (chars/4 approximation), NOT real provider
// usage. Deliberately kept for the initial working submission even though
// @google/genai's responses carry real usageMetadata -- wiring that in
// requires an explicit turn-vs-step attribution decision (a single Gemini
// turn can contain multiple tool calls) that's deferred; see memory
// project_token_usage_followup for the follow-up plan.
const COST_PER_1K_TOKENS_USD = 0.003;

export function estimateTokensAndCost(argumentos: unknown, resultado: unknown) {
  const inputText = JSON.stringify(argumentos ?? "");
  const outputText = JSON.stringify(resultado ?? "");
  const tokens_entrada = Math.ceil(inputText.length / 4);
  const tokens_salida = Math.ceil(outputText.length / 4);
  const costo_estimado_usd = ((tokens_entrada + tokens_salida) / 1000) * COST_PER_1K_TOKENS_USD;
  return { tokens_entrada, tokens_salida, costo_estimado_usd };
}
