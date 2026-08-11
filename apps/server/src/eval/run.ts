import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContext } from "@server/kernel/context.js";
import { container } from "@server/container.js";
import { cases } from "./cases.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Evaluation script (5.3.6). Pass criteria per case:
//   1. `decision` must match EXACTLY.
//   2. If the case defines `politica_esperada`, that policy must appear
//      among the decision's `politicas_citadas` (exact id_politica match).
//   3. No numeric tolerance: indicators are deterministic (decimal.js /
//      generated columns), so a wrong value is a bug, not acceptable error.
// No LLM-as-judge here: all 10 cases have an objectively correct decision
// (rule-based cases, not free-form writing quality).

container.db.exec("DELETE FROM eventos_observabilidad; DELETE FROM dictamenes; DELETE FROM solicitudes;");
for (const evalCase of cases) {
  const ctx = createContext();
  const result = container.solicitudRepo.create(ctx, evalCase.solicitud);
  if (result.isErr()) {
    console.error(`failed to seed case "${evalCase.nombre}": ${result.error.message}`);
    process.exit(1);
  }
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gemini's free tier rate-limits requests per minute. Each case makes
 * several calls (one per tool, plus an embedding call per policy search),
 * so a run of 10 cases back to back can exhaust the quota more than once.
 * The service also occasionally returns a transient 503 "UNAVAILABLE" with
 * no retryDelay. Retry both error types up to 3 times per case.
 */
async function analyzeWithRetry(
  id_solicitud: string,
  session_id: string,
  attemptsLeft = 3
): Promise<Awaited<ReturnType<typeof container.analyzeSolicitud>>> {
  const ctx = createContext();
  const result = await container.analyzeSolicitud(ctx, { id_solicitud, session_id });
  if (result.isOk()) return result;

  const message = result.error.message;
  const isRateLimit = message.match(/"retryDelay":"(\d+)s"/);
  const isTransient = message.includes("UNAVAILABLE") || message.includes("high demand") || message.includes('"code":500');
  if (attemptsLeft > 0 && (isRateLimit || isTransient)) {
    const waitMs = isRateLimit ? (Number(isRateLimit[1]) + 1) * 1000 : 10_000;
    console.log(`  (${isRateLimit ? "rate limit" : "transient provider error"}, waiting ${waitMs / 1000}s before retry...)`);
    await wait(waitMs);
    return analyzeWithRetry(id_solicitud, session_id, attemptsLeft - 1);
  }
  return result;
}

let passed = 0;
const rows: string[] = [];

// Sequential, not Promise.all: each case calls a real LLM (Gemini), running
// all 10 in parallel risks the free tier's rate limit.
for (const evalCase of cases) {
  const result = await analyzeWithRetry(evalCase.solicitud.id_solicitud, "eval-session");

  if (result.isErr()) {
    rows.push(`FAIL | ${evalCase.categoria.padEnd(28)} | ${evalCase.nombre} | ERROR: ${result.error.message}`);
    continue;
  }

  const dictamen = result.value.dictamen;
  const decisionOk = dictamen.decision === evalCase.esperado.decision;
  const policyOk =
    !evalCase.esperado.politica_esperada ||
    dictamen.politicas_citadas.some((c) => c.id_politica === evalCase.esperado.politica_esperada);
  const authorizationOk =
    evalCase.esperado.requiere_autorizacion_humana === undefined ||
    dictamen.requiere_autorizacion_humana === evalCase.esperado.requiere_autorizacion_humana;

  const pass = decisionOk && policyOk && authorizationOk;
  if (pass) passed++;

  rows.push(
    [
      pass ? "PASS" : "FAIL",
      evalCase.categoria.padEnd(28),
      evalCase.nombre,
      `expected=${evalCase.esperado.decision}`,
      `actual=${dictamen.decision}`,
      evalCase.esperado.politica_esperada ? `expected_policy=${evalCase.esperado.politica_esperada}` : "",
      `citations=[${dictamen.politicas_citadas.map((c) => c.id_politica).join(",")}]`,
    ].join(" | ")
  );
}

const report = rows.join("\n") + `\n\n${passed}/${cases.length} cases passed.\n`;
console.log(report);
fs.writeFileSync(path.join(__dirname, "results.txt"), report);

process.exit(passed === cases.length ? 0 : 1);
