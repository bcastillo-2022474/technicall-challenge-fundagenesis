import { db } from "./db.js";
import type { EventoObservabilidad } from "./types.js";

// 5.3.7: cada ejecucion deja registro consultable de sesion, version del
// prompt, modelo, secuencia de herramientas con argumentos/resultados,
// tokens, latencia y costo estimado. Como el "modelo" es un stub sin LLM,
// tokens/costo se estiman por longitud de texto (ver estimarTokensYCosto),
// documentado en README: con un LLM real vendrian del uso reportado por la
// API del proveedor.

export function registrarEvento(e: EventoObservabilidad) {
  db.prepare(
    `INSERT INTO eventos_observabilidad (
      session_id, id_solicitud, prompt_version, modelo, herramienta,
      argumentos_json, resultado_json, tokens_entrada, tokens_salida,
      latencia_ms, costo_estimado_usd, created_at
    ) VALUES (
      @session_id, @id_solicitud, @prompt_version, @modelo, @herramienta,
      @argumentos_json, @resultado_json, @tokens_entrada, @tokens_salida,
      @latencia_ms, @costo_estimado_usd, @created_at
    )`
  ).run({
    session_id: e.session_id,
    id_solicitud: e.id_solicitud,
    prompt_version: e.prompt_version,
    modelo: e.modelo,
    herramienta: e.herramienta,
    argumentos_json: JSON.stringify(e.argumentos),
    resultado_json: JSON.stringify(e.resultado),
    tokens_entrada: e.tokens_entrada,
    tokens_salida: e.tokens_salida,
    latencia_ms: e.latencia_ms,
    costo_estimado_usd: e.costo_estimado_usd,
    created_at: new Date().toISOString(),
  });
}

const COSTO_POR_1K_TOKENS_USD = 0.003; // orden de magnitud tipico de un modelo mediano

export function estimarTokensYCosto(argumentos: unknown, resultado: unknown) {
  const textoEntrada = JSON.stringify(argumentos ?? "");
  const textoSalida = JSON.stringify(resultado ?? "");
  const tokens_entrada = Math.ceil(textoEntrada.length / 4); // heuristica ~4 chars/token
  const tokens_salida = Math.ceil(textoSalida.length / 4);
  const costo_estimado_usd = ((tokens_entrada + tokens_salida) / 1000) * COSTO_POR_1K_TOKENS_USD;
  return { tokens_entrada, tokens_salida, costo_estimado_usd };
}

export function obtenerEventosPorSesion(session_id: string) {
  return db
    .prepare("SELECT * FROM eventos_observabilidad WHERE session_id = ? ORDER BY id_evento ASC")
    .all(session_id);
}
