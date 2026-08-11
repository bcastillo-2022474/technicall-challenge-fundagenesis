import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { Solicitud } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";
import { toCents } from "@server/origination/domain/money.js";

export type CreateSolicitudInput = Solicitud;

export function initSolicitudRepo(deps: { db: Database.Database }) {
  const insertStmt = deps.db.prepare(`
    INSERT INTO solicitudes (
      id_solicitud, nombre_empresa, sector, meses_operacion, monto_solicitado_centavos,
      plazo_meses, destino_fondos, ventas_anuales_centavos, utilidad_neta_centavos,
      activos_totales_centavos, pasivos_totales_centavos, deuda_vigente_anual_centavos,
      score_historial, garantia_ofrecida, fecha_solicitud
    ) VALUES (
      @id_solicitud, @nombre_empresa, @sector, @meses_operacion, @monto_solicitado_centavos,
      @plazo_meses, @destino_fondos, @ventas_anuales_centavos, @utilidad_neta_centavos,
      @activos_totales_centavos, @pasivos_totales_centavos, @deuda_vigente_anual_centavos,
      @score_historial, @garantia_ofrecida, @fecha_solicitud
    )
  `);

  return {
    create(_ctx: Context, input: CreateSolicitudInput): Result<void, InfraError> {
      try {
        insertStmt.run({
          id_solicitud: input.id_solicitud,
          nombre_empresa: input.nombre_empresa,
          sector: input.sector,
          meses_operacion: input.meses_operacion,
          monto_solicitado_centavos: toCents(input.monto_solicitado),
          plazo_meses: input.plazo_meses,
          destino_fondos: input.destino_fondos,
          ventas_anuales_centavos: toCents(input.ventas_anuales),
          utilidad_neta_centavos: toCents(input.utilidad_neta),
          activos_totales_centavos: toCents(input.activos_totales),
          pasivos_totales_centavos: toCents(input.pasivos_totales),
          deuda_vigente_anual_centavos: toCents(input.deuda_vigente_anual),
          score_historial: input.score_historial,
          garantia_ofrecida: input.garantia_ofrecida,
          fecha_solicitud: input.fecha_solicitud,
        });
        return ok(undefined);
      } catch (e) {
        return err(new InfraError(`failed to insert solicitud ${input.id_solicitud}`, e as Error));
      }
    },
  };
}

export type SolicitudRepo = ReturnType<typeof initSolicitudRepo>;
