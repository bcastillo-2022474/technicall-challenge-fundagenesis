import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { EventoObservabilidad } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";

type EventoRow = {
  id_evento: number;
  session_id: string;
  id_solicitud: string | null;
  prompt_version: string;
  modelo: string;
  herramienta: string;
  argumentos_json: string;
  resultado_json: string;
  tokens_entrada: number;
  tokens_salida: number;
  latencia_ms: number;
  costo_estimado_usd: number;
  created_at: string;
};

export function initGetEventosPorSesion(deps: { db: Database.Database }) {
  const stmt = deps.db.prepare("SELECT * FROM eventos_observabilidad WHERE session_id = ? ORDER BY id_evento ASC");

  return (_ctx: Context, session_id: string): Result<EventoObservabilidad[], InfraError> => {
    try {
      const rows = stmt.all(session_id) as EventoRow[];
      return ok(
        rows.map((row) => ({
          id_evento: row.id_evento,
          session_id: row.session_id,
          id_solicitud: row.id_solicitud,
          prompt_version: row.prompt_version,
          modelo: row.modelo,
          herramienta: row.herramienta,
          argumentos: JSON.parse(row.argumentos_json),
          resultado: JSON.parse(row.resultado_json),
          tokens_entrada: row.tokens_entrada,
          tokens_salida: row.tokens_salida,
          latencia_ms: row.latencia_ms,
          costo_estimado_usd: row.costo_estimado_usd,
          created_at: row.created_at,
        }))
      );
    } catch (e) {
      return err(new InfraError(`failed to list events for session ${session_id}`, e as Error));
    }
  };
}

export type GetEventosPorSesion = ReturnType<typeof initGetEventosPorSesion>;
