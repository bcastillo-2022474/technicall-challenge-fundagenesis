import { err, ok, type Result } from "neverthrow";
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { Dictamen, Indicadores } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError, ValidationError, AmountCapExceededError } from "@server/kernel/errors.js";
import { fromCents, fromRatioX10000 } from "@server/origination/domain/money.js";

export type InsertDictamenInput = {
  id_dictamen: string;
  id_solicitud: string;
  clave_idempotencia: string;
  dictamen: Dictamen;
  monto_solicitado: string;
  estado: "PENDIENTE_AUTORIZACION" | "EN_FIRME";
  requiereAutorizacionHumana: boolean;
  tope_politica_aplicable: string | null;
  session_id: string;
  prompt_version: string;
  modelo: string;
};

// Pure storage translation, no guardrail/business logic -- see command/
// register-decision.ts for the G1/G2/G4 orchestration that used to live
// here. This repo only knows how to read/write rows.
export function initDictamenRepo(deps: { db: Database.Database }) {
  const findByIdempotencyKeyStmt = deps.db.prepare(
    "SELECT id_dictamen, estado FROM dictamenes WHERE clave_idempotencia = ?"
  );
  const getIndicadoresRealesStmt = deps.db.prepare(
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
    findByIdempotencyKey(
      _ctx: Context,
      clave_idempotencia: string
    ): { id_dictamen: string; estado: "PENDIENTE_AUTORIZACION" | "EN_FIRME" } | null {
      const row = findByIdempotencyKeyStmt.get(clave_idempotencia) as
        | { id_dictamen: string; estado: "PENDIENTE_AUTORIZACION" | "EN_FIRME" }
        | undefined;
      return row ?? null;
    },

    getIndicadoresReales(_ctx: Context, id_solicitud: string): (Indicadores & { monto_solicitado: string }) | null {
      const row = getIndicadoresRealesStmt.get(id_solicitud) as
        | {
            razon_endeudamiento_x10000: number;
            margen_neto_x10000: number;
            cobertura_servicio_deuda_x10000: number;
            relacion_monto_ventas_x10000: number;
            meses_operacion: number;
            monto_solicitado_centavos: number;
          }
        | undefined;
      if (!row) return null;
      return {
        razon_endeudamiento: fromRatioX10000(row.razon_endeudamiento_x10000),
        margen_neto: fromRatioX10000(row.margen_neto_x10000),
        cobertura_servicio_deuda: fromRatioX10000(row.cobertura_servicio_deuda_x10000),
        relacion_monto_ventas: fromRatioX10000(row.relacion_monto_ventas_x10000),
        antiguedad_meses: row.meses_operacion,
        monto_solicitado: fromCents(row.monto_solicitado_centavos),
      };
    },

    insert(_ctx: Context, input: InsertDictamenInput): Result<void, AmountCapExceededError> {
      try {
        insertStmt.run({
          id_dictamen: input.id_dictamen,
          id_solicitud: input.id_solicitud,
          clave_idempotencia: input.clave_idempotencia,
          decision: input.dictamen.decision,
          estado: input.estado,
          monto_solicitado: input.monto_solicitado,
          monto_recomendado: input.dictamen.monto_recomendado,
          tope_politica_aplicable: input.tope_politica_aplicable,
          plazo_recomendado_meses: input.dictamen.plazo_recomendado_meses,
          indicadores_json: JSON.stringify(input.dictamen.indicadores),
          politicas_citadas_json: JSON.stringify(input.dictamen.politicas_citadas),
          motivos_json: JSON.stringify(input.dictamen.motivos),
          nivel_riesgo: input.dictamen.nivel_riesgo,
          requiere_autorizacion_humana: input.requiereAutorizacionHumana ? 1 : 0,
          confianza: input.dictamen.confianza,
          session_id: input.session_id,
          prompt_version: input.prompt_version,
          modelo: input.modelo,
          created_at: new Date().toISOString(),
        });
        return ok(undefined);
      } catch (e) {
        // G3 fires here when the DB CHECK constraint rejects the amount cap.
        return err(new AmountCapExceededError(`G3: rejected by database constraint: ${(e as Error).message}`, e as Error));
      }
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
