import { err, ok, type Result } from "neverthrow";
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { DictamenSchema, type Dictamen, type Indicadores, type PoliticaCorpus } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import type { EventBus } from "@server/kernel/events.js";
import {
  IncoherentIndicatorsError,
  UnverifiableCitationError,
  ValidationError,
  type OriginationError,
} from "@server/kernel/errors.js";
import { citaEsVerificable } from "@server/origination/adapter/policy-search.js";
import type { DictamenRepo } from "@server/origination/repo/dictamen-repo.js";

export type RegisterDecisionInput = {
  id_solicitud: string;
  dictamen: Dictamen;
  clave_idempotencia: string;
  session_id: string;
  prompt_version: string;
  modelo: string;
  tope_politica_aplicable: string | null;
};

export type RegisterDecisionResult = {
  id_dictamen: string;
  estado: "PENDIENTE_AUTORIZACION" | "EN_FIRME";
};

const AUTHORIZATION_THRESHOLD_QUETZALES = 250000;

// Orchestrates guardrails G1/G2/G4 (G3 is enforced by the DB CHECK, inside
// dictamenRepo.insert) and idempotency, then delegates the actual write to
// dictamenRepo -- this is where that logic lives, not inside the repo,
// since it's business/use-case logic, not storage translation.
export function initRegisterDecision(deps: { corpus: PoliticaCorpus; dictamenRepo: DictamenRepo; eventBus: EventBus }) {
  return (ctx: Context, input: RegisterDecisionInput): Result<RegisterDecisionResult, OriginationError> => {
    const existing = deps.dictamenRepo.findByIdempotencyKey(ctx, input.clave_idempotencia);
    if (existing) return ok(existing);

    const parsed = DictamenSchema.safeParse(input.dictamen);
    if (!parsed.success) {
      return err(new ValidationError(`invalid dictamen schema: ${parsed.error.message}`));
    }

    const real = deps.dictamenRepo.getIndicadoresReales(ctx, input.id_solicitud);
    if (!real) return err(new ValidationError(`solicitud ${input.id_solicitud} not found`));

    // G2: numeric coherence, string-exact against the deterministic source
    // (the generated columns), never a tolerance comparison.
    for (const campo of ["razon_endeudamiento", "margen_neto", "cobertura_servicio_deuda", "relacion_monto_ventas", "antiguedad_meses"] as (keyof Indicadores)[]) {
      if (String(input.dictamen.indicadores[campo]) !== String(real[campo])) {
        return err(
          new IncoherentIndicatorsError(
            `G2: indicator '${campo}' does not match deterministic calculation (${input.dictamen.indicadores[campo]} != ${real[campo]})`
          )
        );
      }
    }

    // G1: every citation must exist verbatim in the corpus.
    for (const cita of input.dictamen.politicas_citadas) {
      if (!citaEsVerificable(deps.corpus, cita)) {
        return err(new UnverifiableCitationError(`G1: citation not verifiable against corpus: ${cita.id_politica}`));
      }
    }

    // G4: high amount or high risk requires explicit human authorization.
    const isHighAmount = new Decimal(input.dictamen.monto_recomendado ?? "0").greaterThan(AUTHORIZATION_THRESHOLD_QUETZALES);
    const requiereAutorizacionHumana =
      input.dictamen.requiere_autorizacion_humana || isHighAmount || input.dictamen.nivel_riesgo === "ALTO";
    const estado: RegisterDecisionResult["estado"] = requiereAutorizacionHumana ? "PENDIENTE_AUTORIZACION" : "EN_FIRME";

    const id_dictamen = randomUUID();
    const inserted = deps.dictamenRepo.insert(ctx, {
      id_dictamen,
      id_solicitud: input.id_solicitud,
      clave_idempotencia: input.clave_idempotencia,
      dictamen: input.dictamen,
      monto_solicitado: real.monto_solicitado,
      estado,
      requiereAutorizacionHumana,
      tope_politica_aplicable: input.tope_politica_aplicable,
      session_id: input.session_id,
      prompt_version: input.prompt_version,
      modelo: input.modelo,
    });
    if (inserted.isErr()) return err(inserted.error);

    deps.eventBus.emit(ctx, { type: "dictamen.registered", payload: { id_dictamen, id_solicitud: input.id_solicitud } });
    return ok({ id_dictamen, estado });
  };
}

export type RegisterDecision = ReturnType<typeof initRegisterDecision>;
