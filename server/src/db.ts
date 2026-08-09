import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const db = new Database(path.join(__dirname, "..", "originacion.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ---------------------------------------------------------------------------
// Precalculo de indicadores (5.3.1): estrategia = "cache en aplicacion".
// Las columnas ind_* se llenan una vez, en codigo (decimal.js, ver
// indicadores.ts), cuando se genera la solicitud. Nunca los calcula el LLM.
// Invalidacion: como 5.6 saca del alcance el mantenimiento de solicitudes
// (los datos se generan una sola vez), no hay flujo de "editar solicitud";
// si existiera, invalidar = volver a llamar recalcularYGuardarIndicadores(id)
// y sobreescribir estas columnas. Ver README para la comparacion contra vista
// materializada / columna generada / trigger.
// ---------------------------------------------------------------------------
db.exec(`
CREATE TABLE IF NOT EXISTS solicitudes (
  id_solicitud TEXT PRIMARY KEY,
  nombre_empresa TEXT NOT NULL,
  sector TEXT NOT NULL,
  meses_operacion INTEGER NOT NULL,
  monto_solicitado TEXT NOT NULL,
  plazo_meses INTEGER NOT NULL,
  destino_fondos TEXT NOT NULL,
  ventas_anuales TEXT NOT NULL,
  utilidad_neta TEXT NOT NULL,
  activos_totales TEXT NOT NULL,
  pasivos_totales TEXT NOT NULL,
  deuda_vigente_anual TEXT NOT NULL,
  score_historial INTEGER NOT NULL,
  garantia_ofrecida TEXT NOT NULL,
  fecha_solicitud TEXT NOT NULL,
  ind_razon_endeudamiento TEXT NOT NULL,
  ind_margen_neto TEXT NOT NULL,
  ind_cobertura_deuda TEXT NOT NULL,
  ind_relacion_monto_ventas TEXT NOT NULL,
  ind_antiguedad_meses INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dictamenes (
  id_dictamen TEXT PRIMARY KEY,
  id_solicitud TEXT NOT NULL REFERENCES solicitudes(id_solicitud),
  clave_idempotencia TEXT NOT NULL UNIQUE,
  decision TEXT NOT NULL CHECK (decision IN ('APROBADO','RECHAZADO','ESCALADO_A_COMITE')),
  estado TEXT NOT NULL DEFAULT 'PRELIMINAR' CHECK (estado IN ('PRELIMINAR','PENDIENTE_AUTORIZACION','EN_FIRME')),
  monto_solicitado TEXT NOT NULL,
  monto_recomendado TEXT,
  tope_politica_aplicable TEXT,
  plazo_recomendado_meses INTEGER,
  indicadores_json TEXT NOT NULL,
  politicas_citadas_json TEXT NOT NULL,
  motivos_json TEXT NOT NULL,
  nivel_riesgo TEXT NOT NULL CHECK (nivel_riesgo IN ('BAJO','MEDIO','ALTO')),
  requiere_autorizacion_humana INTEGER NOT NULL,
  confianza REAL NOT NULL CHECK (confianza >= 0.0 AND confianza <= 1.0),
  session_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  modelo TEXT NOT NULL,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  -- G3, a nivel de base de datos: el monto recomendado jamas puede superar
  -- el monto solicitado ni el tope de politica vigente registrado en la fila.
  CHECK (
    monto_recomendado IS NULL OR (
      CAST(monto_recomendado AS REAL) <= CAST(monto_solicitado AS REAL) + 0.0005
      AND (
        tope_politica_aplicable IS NULL
        OR CAST(monto_recomendado AS REAL) <= CAST(tope_politica_aplicable AS REAL) + 0.0005
      )
    )
  )
);

CREATE TABLE IF NOT EXISTS eventos_observabilidad (
  id_evento INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  id_solicitud TEXT,
  prompt_version TEXT NOT NULL,
  modelo TEXT NOT NULL,
  herramienta TEXT NOT NULL,
  argumentos_json TEXT NOT NULL,
  resultado_json TEXT NOT NULL,
  tokens_entrada INTEGER NOT NULL DEFAULT 0,
  tokens_salida INTEGER NOT NULL DEFAULT 0,
  latencia_ms INTEGER NOT NULL,
  costo_estimado_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`);
