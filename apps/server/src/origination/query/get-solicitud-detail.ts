import { err, ok, type Result } from "neverthrow";
import type { PoliticaCorpus, ResultadoMotor, Solicitud, Indicadores } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import type { InfraError, NotFoundError } from "@server/kernel/errors.js";
import { evaluateRulesEngine } from "@server/origination/domain/evaluate-rules-engine.js";
import type { GetSolicitud } from "./get-solicitud.js";

export type SolicitudDetail = {
  solicitud: Solicitud;
  indicadores: Indicadores;
  veredictos: ResultadoMotor;
};

// Bundles the same precomputed facts the agent's context injection uses
// (see command/analyze-solicitud.ts) as a plain read, so the static detail
// panel can show them before any analysis run starts.
export function initGetSolicitudDetail(deps: { corpus: PoliticaCorpus; getSolicitud: GetSolicitud }) {
  return (ctx: Context, id_solicitud: string): Result<SolicitudDetail, NotFoundError | InfraError> => {
    const found = deps.getSolicitud(ctx, id_solicitud);
    if (found.isErr()) return err(found.error);
    const { solicitud, indicadores } = found.value;
    const veredictos = evaluateRulesEngine(deps.corpus, solicitud, indicadores);
    return ok({ solicitud, indicadores, veredictos });
  };
}

export type GetSolicitudDetail = ReturnType<typeof initGetSolicitudDetail>;
