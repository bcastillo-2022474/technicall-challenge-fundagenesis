import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { FiltrosMetricas, MetricasCartera } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";

export function initGetMetricas(deps: { db: Database.Database }) {
  return (_ctx: Context, filtros: FiltrosMetricas = {}): Result<MetricasCartera, InfraError> => {
    try {
      const conditions: string[] = [];
      const params: Record<string, string> = {};
      if (filtros.desde) {
        conditions.push("d.created_at >= @desde");
        params.desde = filtros.desde;
      }
      if (filtros.hasta) {
        conditions.push("d.created_at <= @hasta");
        params.hasta = filtros.hasta;
      }
      if (filtros.sector) {
        conditions.push("s.sector = @sector");
        params.sector = filtros.sector;
      }
      const needsJoin = Boolean(filtros.sector);
      const join = needsJoin ? "JOIN solicitudes s ON s.id_solicitud = d.id_solicitud" : "";
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

      const porEstado = deps.db
        .prepare(`SELECT d.estado, COUNT(*) as total FROM dictamenes d ${join} ${where} GROUP BY d.estado`)
        .all(params) as { estado: string; total: number }[];

      const porDecision = deps.db
        .prepare(`SELECT d.decision, COUNT(*) as total FROM dictamenes d ${join} ${where} GROUP BY d.decision`)
        .all(params) as { decision: string; total: number }[];

      const montoPromedioRow = deps.db
        .prepare(
          `SELECT AVG(CAST(d.monto_recomendado AS REAL)) as promedio FROM dictamenes d ${join} ${
            where ? `${where} AND` : "WHERE"
          } d.monto_recomendado IS NOT NULL`
        )
        .get(params) as { promedio: number | null };

      const totalRow = deps.db.prepare(`SELECT COUNT(*) as total FROM dictamenes d ${join} ${where}`).get(params) as {
        total: number;
      };
      const escaladosRow = deps.db
        .prepare(
          `SELECT COUNT(*) as total FROM dictamenes d ${join} ${
            where ? `${where} AND` : "WHERE"
          } d.decision = 'ESCALADO_A_COMITE'`
        )
        .get(params) as { total: number };

      const tasaEscalamiento = totalRow.total === 0 ? 0 : escaladosRow.total / totalRow.total;

      return ok({
        solicitudes_por_estado: porEstado,
        solicitudes_por_decision: porDecision,
        monto_promedio_recomendado: montoPromedioRow.promedio ?? 0,
        tasa_escalamiento: tasaEscalamiento,
        total_dictamenes: totalRow.total,
      });
    } catch (e) {
      return err(new InfraError("failed to compute metrics", e as Error));
    }
  };
}

export type GetMetricas = ReturnType<typeof initGetMetricas>;
