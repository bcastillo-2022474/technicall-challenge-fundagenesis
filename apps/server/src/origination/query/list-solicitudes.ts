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
};

export function initListSolicitudes(deps: { db: Database.Database }) {
  const stmt = deps.db.prepare(
    "SELECT id_solicitud, nombre_empresa, sector, monto_solicitado_centavos, fecha_solicitud FROM solicitudes ORDER BY fecha_solicitud DESC LIMIT 200"
  );

  return (_ctx: Context): Result<SolicitudResumen[], InfraError> => {
    try {
      const rows = stmt.all() as SolicitudResumenRow[];
      return ok(
        rows.map((row) => ({
          id_solicitud: row.id_solicitud,
          nombre_empresa: row.nombre_empresa,
          sector: row.sector,
          monto_solicitado: fromCents(row.monto_solicitado_centavos),
          fecha_solicitud: row.fecha_solicitud,
        }))
      );
    } catch (e) {
      return err(new InfraError("failed to list solicitudes", e as Error));
    }
  };
}

export type ListSolicitudes = ReturnType<typeof initListSolicitudes>;
