import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";

export type RecordEventInput = {
  session_id: string;
  id_solicitud: string | null;
  prompt_version: string;
  modelo: string;
  herramienta: string;
  argumentos: unknown;
  resultado: unknown;
  tokens_entrada: number;
  tokens_salida: number;
  latencia_ms: number;
  costo_estimado_usd: number;
};

export function initObservabilityRepo(deps: { db: Database.Database }) {
  const insertStmt = deps.db.prepare(`
    INSERT INTO eventos_observabilidad (
      session_id, id_solicitud, prompt_version, modelo, herramienta,
      argumentos_json, resultado_json, tokens_entrada, tokens_salida,
      latencia_ms, costo_estimado_usd, created_at
    ) VALUES (
      @session_id, @id_solicitud, @prompt_version, @modelo, @herramienta,
      @argumentos_json, @resultado_json, @tokens_entrada, @tokens_salida,
      @latencia_ms, @costo_estimado_usd, @created_at
    )
  `);

  return {
    recordEvent(_ctx: Context, input: RecordEventInput): Result<void, InfraError> {
      try {
        insertStmt.run({
          session_id: input.session_id,
          id_solicitud: input.id_solicitud,
          prompt_version: input.prompt_version,
          modelo: input.modelo,
          herramienta: input.herramienta,
          argumentos_json: JSON.stringify(input.argumentos),
          resultado_json: JSON.stringify(input.resultado),
          tokens_entrada: input.tokens_entrada,
          tokens_salida: input.tokens_salida,
          latencia_ms: input.latencia_ms,
          costo_estimado_usd: input.costo_estimado_usd,
          created_at: new Date().toISOString(),
        });
        return ok(undefined);
      } catch (e) {
        return err(new InfraError("failed to record observability event", e as Error));
      }
    },
  };
}

export type ObservabilityRepo = ReturnType<typeof initObservabilityRepo>;
