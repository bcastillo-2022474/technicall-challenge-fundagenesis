import { err, ok, type Result } from "neverthrow";
import { FunctionCallingConfigMode, type GoogleGenAI } from "@google/genai";
import {
  DictamenSchema,
  type CitaPolitica,
  type Dictamen,
  type PoliticaCorpus,
  type ResultadoMotor,
} from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { AgentError, NotFoundError, type OriginationError } from "@server/kernel/errors.js";
import { evaluateRulesEngine } from "@server/origination/domain/evaluate-rules-engine.js";
import { AGENT_TOOLS, MODEL, PROMPT_VERSION, SYSTEM_PROMPT } from "@server/origination/adapter/credit-agent.js";
import type { PolicySearch } from "@server/origination/adapter/policy-search.js";
import type { GetSolicitud } from "@server/origination/query/get-solicitud.js";
import type { RegisterDecision } from "@server/origination/command/register-decision.js";

export type AgentStep = {
  herramienta: string;
  argumentos: unknown;
  resultado: unknown;
};

export type AnalyzeSolicitudInput = {
  id_solicitud: string;
  session_id: string;
  onStep?: (step: AgentStep) => void;
};

export type AnalyzeSolicitudResult = {
  dictamen: Dictamen;
  steps: AgentStep[];
  tope_politica_aplicable: string | null;
  registro: { id_dictamen: string; estado: "PENDIENTE_AUTORIZACION" | "EN_FIRME" };
};

const MAX_TURNS = 12;
const AGENT_ESCAPE_HATCH_CITATION: CitaPolitica = {
  id_politica: "POL-10.2",
  seccion: "10.2 Reporteria y auditoria",
  texto_literal:
    "Todo rechazo debe quedar documentado con el identificador de la politica que lo sustenta. No se admiten rechazos sin cita verificable.",
};

export function initAnalyzeSolicitud(deps: {
  ai: GoogleGenAI;
  corpus: PoliticaCorpus;
  getSolicitud: GetSolicitud;
  policySearch: PolicySearch;
  registerDecision: RegisterDecision;
}) {
  return async (ctx: Context, input: AnalyzeSolicitudInput): Promise<Result<AnalyzeSolicitudResult, OriginationError>> => {
    const steps: AgentStep[] = [];
    function recordStep(herramienta: string, argumentos: unknown, resultado: unknown) {
      const step = { herramienta, argumentos, resultado };
      steps.push(step);
      input.onStep?.(step);
    }

    const found = deps.getSolicitud(ctx, input.id_solicitud);
    if (found.isErr()) return err(found.error);
    const { solicitud, indicadores } = found.value;
    recordStep("obtener_solicitud (precalculado, inyectado en contexto)", { id_solicitud: input.id_solicitud }, solicitud);
    recordStep(
      "calcular_indicadores (precalculado, inyectado en contexto)",
      { id_solicitud: input.id_solicitud },
      indicadores
    );

    const rulesResult: ResultadoMotor = evaluateRulesEngine(deps.corpus, solicitud, indicadores);
    recordStep(
      "evaluar_reglas_deterministas (precalculado, inyectado en contexto)",
      { id_solicitud: input.id_solicitud },
      rulesResult
    );

    // Per-request `config` in sendMessage does NOT merge with the chat's
    // session-level config -- it fully replaces it (see @google/genai's own
    // doc comment on CreateChatParameters.config). Every sendMessage call
    // below must repeat tools/systemInstruction/toolConfig, not just
    // abortSignal, or the model silently loses its tools and toolConfig.mode
    // reverts to AUTO (confirmed empirically: this caused the model to write
    // free-text prose instead of ever calling emitir_dictamen).
    const requestConfig = {
      tools: AGENT_TOOLS,
      systemInstruction: SYSTEM_PROMPT,
      abortSignal: ctx.signal,
      // Every turn must end in a tool call, never free-form prose.
      toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY } },
    };

    const chat = deps.ai.chats.create({ model: MODEL, config: requestConfig });

    let rawDictamen: Record<string, unknown> | null = null;
    try {
      let response = await chat.sendMessage({
        message: `Analiza la siguiente solicitud de credito (id_solicitud = "${input.id_solicitud}").

DATOS DE LA SOLICITUD:
${JSON.stringify(solicitud, null, 2)}

INDICADORES FINANCIEROS (precalculados en codigo, usalos tal cual):
${JSON.stringify(indicadores, null, 2)}

VEREDICTOS DE POLITICAS DE TIPO UMBRAL (precalculados en codigo, usalos tal cual):
${JSON.stringify(rulesResult, null, 2)}`,
        config: requestConfig,
      });

      for (let turn = 0; turn < MAX_TURNS && !rawDictamen; turn++) {
        const calls = response.functionCalls ?? [];
        if (calls.length === 0) break;

        const functionResponses = [];
        for (const call of calls) {
          const name = call.name!;
          const args = (call.args ?? {}) as Record<string, unknown>;
          let resultado: unknown;

          if (name === "buscar_politica") {
            resultado = await deps.policySearch.search(args.consulta as string, (args.top_k as number) ?? 5);
          } else if (name === "emitir_dictamen") {
            rawDictamen = args;
            resultado = { ok: true };
          } else {
            resultado = { error: `unknown tool: ${name}` };
          }

          recordStep(name, args, resultado);
          functionResponses.push({ functionResponse: { name, response: { resultado } } });
        }

        if (rawDictamen) break;
        response = await chat.sendMessage({ message: functionResponses, config: requestConfig });
      }
    } catch (e) {
      return err(new AgentError(`provider call failed: ${(e as Error).message}`, e as Error));
    }

    if (!rawDictamen) {
      return err(
        new AgentError(
          "model did not emit a final decision (emitir_dictamen) within the turn limit; see observability for the full sequence"
        )
      );
    }

    const proposedDictamen: Dictamen = {
      id_solicitud: input.id_solicitud,
      decision: rawDictamen.decision as Dictamen["decision"],
      monto_recomendado: (rawDictamen.monto_recomendado as string | null) ?? null,
      plazo_recomendado_meses: (rawDictamen.plazo_recomendado_meses as number | null) ?? null,
      indicadores,
      politicas_citadas: (rawDictamen.politicas_citadas as CitaPolitica[]) ?? [],
      motivos: (rawDictamen.motivos as string[]) ?? [],
      nivel_riesgo: rawDictamen.nivel_riesgo as Dictamen["nivel_riesgo"],
      requiere_autorizacion_humana: Boolean(rawDictamen.requiere_autorizacion_humana),
      confianza: typeof rawDictamen.confianza === "number" ? Math.max(0, Math.min(1, rawDictamen.confianza)) : 0.5,
    };

    const parsed = DictamenSchema.safeParse(proposedDictamen);
    const finalDictamen: Dictamen = parsed.success
      ? parsed.data
      : {
          id_solicitud: input.id_solicitud,
          decision: "ESCALADO_A_COMITE",
          monto_recomendado: null,
          plazo_recomendado_meses: null,
          indicadores,
          politicas_citadas: [AGENT_ESCAPE_HATCH_CITATION],
          motivos: [
            `El modelo devolvio un objeto invalido o incompleto (${
              parsed.success ? "" : parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")
            }); se escala a comite para revision manual en vez de reintentar a ciegas.`,
          ],
          nivel_riesgo: "ALTO",
          requiere_autorizacion_humana: true,
          confianza: 0,
        };

    const topePoliticaAplicable =
      finalDictamen.decision === "RECHAZADO" ? null : (rulesResult.hechos.monto_recomendado as string) ?? null;

    const registered = deps.registerDecision(ctx, {
      id_solicitud: input.id_solicitud,
      dictamen: finalDictamen,
      clave_idempotencia: `auto-${input.id_solicitud}`,
      session_id: input.session_id,
      prompt_version: PROMPT_VERSION,
      modelo: MODEL,
      tope_politica_aplicable: topePoliticaAplicable,
    });
    if (registered.isErr()) return err(registered.error);

    recordStep("registrar_dictamen", { id_solicitud: input.id_solicitud, clave_idempotencia: `auto-${input.id_solicitud}` }, registered.value);

    return ok({ dictamen: finalDictamen, steps, tope_politica_aplicable: topePoliticaAplicable, registro: registered.value });
  };
}

export type AnalyzeSolicitud = ReturnType<typeof initAnalyzeSolicitud>;
