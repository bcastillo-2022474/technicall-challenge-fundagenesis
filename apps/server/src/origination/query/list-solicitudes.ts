import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { SolicitudResumen } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";
import { fromCents } from "@server/origination/domain/money.js";

type SolicitudResumenRow = {
  id_solicitud: string;
  nombre_empresa: string;
  sector: SolicitudResumen["sector"];
  monto_solicitado_centavos: number;
  fecha_solicitud: string;
  estado_dictamen: "PENDIENTE_AUTORIZACION" | null;
};

export type ListSolicitudesFiltro = "sin_analizar" | "pendiente_autorizacion";

// The queue only ever shows work still needing attention: no dictamen yet, or a
// dictamen awaiting the analyst's confirmation (G4). Once a dictamen reaches
// EN_FIRME the request is dispatched and drops out of this view entirely --
// its record lives on in the metrics/dictamenes history, not here.
const BASE_QUERY = `
  SELECT
    s.id_solicitud,
    s.nombre_empresa,
    s.sector,
    s.monto_solicitado_centavos,
    s.fecha_solicitud,
    (
      SELECT d.estado FROM dictamenes d
      WHERE d.id_solicitud = s.id_solicitud
      ORDER BY d.created_at DESC
      LIMIT 1
    ) AS estado_dictamen
  FROM solicitudes s
  WHERE (
    SELECT d.estado FROM dictamenes d
    WHERE d.id_solicitud = s.id_solicitud
    ORDER BY d.created_at DESC
    LIMIT 1
  ) IS NOT 'EN_FIRME'
`;

export function initListSolicitudes(deps: { db: Database.Database }) {
  const stmtAll = deps.db.prepare(`${BASE_QUERY} ORDER BY s.fecha_solicitud DESC LIMIT 200`);
  const stmtSinAnalizar = deps.db.prepare(
    `${BASE_QUERY} AND estado_dictamen IS NULL ORDER BY s.fecha_solicitud DESC LIMIT 200`
  );
  const stmtPendienteAutorizacion = deps.db.prepare(
    `${BASE_QUERY} AND estado_dictamen = 'PENDIENTE_AUTORIZACION' ORDER BY s.fecha_solicitud DESC LIMIT 200`
  );

  return (_ctx: Context, filtro?: ListSolicitudesFiltro): Result<SolicitudResumen[], InfraError> => {
    try {
      const stmt = filtro === "sin_analizar" ? stmtSinAnalizar : filtro === "pendiente_autorizacion" ? stmtPendienteAutorizacion : stmtAll;
      const rows = stmt.all() as SolicitudResumenRow[];
      return ok(
        rows.map((row) => ({
          id_solicitud: row.id_solicitud,
          nombre_empresa: row.nombre_empresa,
          sector: row.sector,
          monto_solicitado: fromCents(row.monto_solicitado_centavos),
          fecha_solicitud: row.fecha_solicitud,
          estado_dictamen: row.estado_dictamen,
        }))
      );
    } catch (e) {
      return err(new InfraError("failed to list solicitudes", e as Error));
    }
  };
}

export type ListSolicitudes = ReturnType<typeof initListSolicitudes>;
