import { err, ok, type Result } from "neverthrow";
import Decimal from "decimal.js";
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { DictamenSchema, type Dictamen, type Indicadores, type PoliticaCorpus } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import type { EventBus } from "@server/kernel/events.js";
import {
  AmountCapExceededError,
  IncoherentIndicatorsError,
  InfraError,
  UnverifiableCitationError,
  ValidationError,
  type OriginationError,
} from "@server/kernel/errors.js";
import { citaEsVerificable } from "@server/origination/adapter/policy-search.js";
import { fromCents, fromRatioX10000 } from "@server/origination/domain/money.js";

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

export function initDictamenRepo(deps: { db: Database.Database; corpus: PoliticaCorpus; eventBus: EventBus }) {
  const findByIdempotencyKeyStmt = deps.db.prepare(
    "SELECT id_dictamen, estado FROM dictamenes WHERE clave_idempotencia = ?"
  );
  const getRealIndicatorsStmt = deps.db.prepare(
    "SELECT razon_endeudamiento_x10000, margen_neto_x10000, cobertura_servicio_deuda_x10000, relacion_monto_ventas_x10000, meses_operacion, monto_solicitado_centavos FROM solicitudes WHERE id_solicitud = ?"
  );
  const insertStmt = deps.db.prepare(`
    INSERT INTO dictamenes (
      id_dictamen, id_solicitud, clave_idempotencia, decision, estado,
      monto_solicitado, monto_recomendado, tope_politica_aplicable, plazo_recomendado_meses,
      indicadores_json, politicas_citadas_json, motivos_json, nivel_riesgo,
      requiere_autorizacion_humana, confianza, session_id, prompt_version, modelo, created_at
    ) VALUES (
      @id_dictamen, @id_solicitud, @clave_idempotencia, @decision, @estado,
      @monto_solicitado, @monto_recomendado, @tope_politica_aplicable, @plazo_recomendado_meses,
      @indicadores_json, @politicas_citadas_json, @motivos_json, @nivel_riesgo,
      @requiere_autorizacion_humana, @confianza, @session_id, @prompt_version, @modelo, @created_at
    )
  `);

  return {
    register(ctx: Context, input: RegisterDecisionInput): Result<RegisterDecisionResult, OriginationError> {
      const existing = findByIdempotencyKeyStmt.get(input.clave_idempotencia) as
        | { id_dictamen: string; estado: RegisterDecisionResult["estado"] }
        | undefined;
      if (existing) return ok({ id_dictamen: existing.id_dictamen, estado: existing.estado });

      const parsed = DictamenSchema.safeParse(input.dictamen);
      if (!parsed.success) {
        return err(new ValidationError(`invalid dictamen schema: ${parsed.error.message}`));
      }

      const realIndicatorsRow = getRealIndicatorsStmt.get(input.id_solicitud) as
        | {
            razon_endeudamiento_x10000: number;
            margen_neto_x10000: number;
            cobertura_servicio_deuda_x10000: number;
            relacion_monto_ventas_x10000: number;
            meses_operacion: number;
            monto_solicitado_centavos: number;
          }
        | undefined;
      if (!realIndicatorsRow) return err(new ValidationError(`solicitud ${input.id_solicitud} not found`));

      // G2: numeric coherence, string-exact against the deterministic source
      // (the generated columns), never a tolerance comparison.
      const realIndicadores: Indicadores = {
        razon_endeudamiento: fromRatioX10000(realIndicatorsRow.razon_endeudamiento_x10000),
        margen_neto: fromRatioX10000(realIndicatorsRow.margen_neto_x10000),
        cobertura_servicio_deuda: fromRatioX10000(realIndicatorsRow.cobertura_servicio_deuda_x10000),
        relacion_monto_ventas: fromRatioX10000(realIndicatorsRow.relacion_monto_ventas_x10000),
        antiguedad_meses: realIndicatorsRow.meses_operacion,
      };
      for (const campo of Object.keys(realIndicadores) as (keyof Indicadores)[]) {
        if (String(input.dictamen.indicadores[campo]) !== String(realIndicadores[campo])) {
          return err(
            new IncoherentIndicatorsError(
              `G2: indicator '${campo}' does not match deterministic calculation (${input.dictamen.indicadores[campo]} != ${realIndicadores[campo]})`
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
      const isHighAmount = new Decimal(input.dictamen.monto_recomendado ?? "0").greaterThan(
        AUTHORIZATION_THRESHOLD_QUETZALES
      );
      const requiresAuthorization =
        input.dictamen.requiere_autorizacion_humana || isHighAmount || input.dictamen.nivel_riesgo === "ALTO";
      const estado: RegisterDecisionResult["estado"] = requiresAuthorization ? "PENDIENTE_AUTORIZACION" : "EN_FIRME";

      const id_dictamen = randomUUID();
      try {
        insertStmt.run({
          id_dictamen,
          id_solicitud: input.id_solicitud,
          clave_idempotencia: input.clave_idempotencia,
          decision: input.dictamen.decision,
          estado,
          monto_solicitado: fromCents(realIndicatorsRow.monto_solicitado_centavos),
          monto_recomendado: input.dictamen.monto_recomendado,
          tope_politica_aplicable: input.tope_politica_aplicable,
          plazo_recomendado_meses: input.dictamen.plazo_recomendado_meses,
          indicadores_json: JSON.stringify(input.dictamen.indicadores),
          politicas_citadas_json: JSON.stringify(input.dictamen.politicas_citadas),
          motivos_json: JSON.stringify(input.dictamen.motivos),
          nivel_riesgo: input.dictamen.nivel_riesgo,
          requiere_autorizacion_humana: requiresAuthorization ? 1 : 0,
          confianza: input.dictamen.confianza,
          session_id: input.session_id,
          prompt_version: input.prompt_version,
          modelo: input.modelo,
          created_at: new Date().toISOString(),
        });
      } catch (e) {
        // G3 fires here when the DB CHECK constraint rejects the amount cap.
        return err(new AmountCapExceededError(`G3: rejected by database constraint: ${(e as Error).message}`, e as Error));
      }

      deps.eventBus.emit(ctx, { type: "dictamen.registered", payload: { id_dictamen, id_solicitud: input.id_solicitud } });
      return ok({ id_dictamen, estado });
    },

    confirm(_ctx: Context, id_dictamen: string): Result<{ estado: "EN_FIRME" }, ValidationError | InfraError> {
      const row = deps.db.prepare("SELECT estado FROM dictamenes WHERE id_dictamen = ?").get(id_dictamen) as
        | { estado: string }
        | undefined;
      if (!row) return err(new ValidationError(`dictamen ${id_dictamen} not found`));
      if (row.estado !== "PENDIENTE_AUTORIZACION") {
        return err(new ValidationError(`dictamen is in state '${row.estado}', does not require confirmation`));
      }
      try {
        deps.db
          .prepare("UPDATE dictamenes SET estado = 'EN_FIRME', confirmed_at = ? WHERE id_dictamen = ?")
          .run(new Date().toISOString(), id_dictamen);
        return ok({ estado: "EN_FIRME" });
      } catch (e) {
        return err(new InfraError(`failed to confirm dictamen ${id_dictamen}`, e as Error));
      }
    },
  };
}

export type DictamenRepo = ReturnType<typeof initDictamenRepo>;
