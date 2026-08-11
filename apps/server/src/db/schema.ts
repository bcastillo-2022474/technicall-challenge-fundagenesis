// ---------------------------------------------------------------------------
// Indicator pre-calculation (5.3.1 / questionnaire 1.3): strategy = GENERATED
// COLUMN, not "calculation in application with cache" (that was the bug in the
// previous MVP that prompted this rewrite: the docs said generated column, but
// the code was inserting pre-calculated values from TypeScript).
//
// Why amounts are stored as INTEGER (cents) and not as TEXT decimal: a SQLite
// GENERATED ALWAYS AS expression can only use SQLite's native arithmetic. If
// amounts were TEXT and the expression used CAST(...AS REAL), we would
// reintroduce the same binary floating-point error that decimal.js exists to
// avoid -- breaking guardrail G2 (exact numeric coherence against
// calculateIndicators). With cents as INTEGER, the ratio scaled x10000 is exact
// INTEGER arithmetic: no binary approximation at any point.
//
// Verified empirically (not assumed) before adopting this design:
// - SQLite's ROUND() on an exact tie (e.g. 1/32 = 0.03125) rounds the same as
//   decimal.js with ROUND_HALF_UP (both give 0.0313) for non-negative values,
//   which is the only case possible here (financial amounts).
// - The formula for coverage_debt_service (which in decimal.js is a quotient
//   of two divisions: amount/(term_months/12), then profit/(that payment +
//   existing_debt)) is algebraically equivalent to a single fraction:
//   profit*term_months / (amount*12 + existing_debt*term_months) -- it was
//   verified that both forms give the same result before using it here.
//
// The application NEVER calculates these indicators to write them: it reads them
// from these columns. calculateIndicatorsFromCents (domain/calculate-indicators.ts)
// is ONLY used for (a) formatting these generated columns to the "0.XXXX" form
// that the contract requires, and (b) guardrail G2, where they are recalculated
// independently and compared against what the LLM said.
// ---------------------------------------------------------------------------

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS solicitudes (
  id_solicitud TEXT PRIMARY KEY,
  nombre_empresa TEXT NOT NULL,
  sector TEXT NOT NULL,
  meses_operacion INTEGER NOT NULL,
  monto_solicitado_centavos INTEGER NOT NULL,
  plazo_meses INTEGER NOT NULL,
  destino_fondos TEXT NOT NULL,
  ventas_anuales_centavos INTEGER NOT NULL,
  utilidad_neta_centavos INTEGER NOT NULL,
  activos_totales_centavos INTEGER NOT NULL,
  pasivos_totales_centavos INTEGER NOT NULL,
  deuda_vigente_anual_centavos INTEGER NOT NULL,
  score_historial INTEGER NOT NULL,
  garantia_ofrecida TEXT NOT NULL,
  fecha_solicitud TEXT NOT NULL,

  -- The 5 indicators from 5.3.1 as generated and persisted columns
  -- (STORED, not VIRTUAL: optimizes reads in exchange for slower writes,
  -- correct tradeoff because they are read constantly and written only
  -- once per request -- see 5.6, no edit flow).
  -- Scaled x10000 as INTEGER (exactly 4 decimals, no floating-point).
  razon_endeudamiento_x10000 INTEGER GENERATED ALWAYS AS (
    CASE WHEN activos_totales_centavos = 0 THEN 0
    ELSE ROUND((pasivos_totales_centavos * 10000.0) / activos_totales_centavos)
    END
  ) STORED,

  margen_neto_x10000 INTEGER GENERATED ALWAYS AS (
    CASE WHEN ventas_anuales_centavos = 0 THEN 0
    ELSE ROUND((utilidad_neta_centavos * 10000.0) / ventas_anuales_centavos)
    END
  ) STORED,

  -- coverage_debt_service = profit / (estimated_annual_payment + existing_debt)
  -- estimated_annual_payment = amount / (term_months/12) (linear amortization, see
  -- domain/calculate-indicators.ts). Rewritten as a single fraction:
  -- profit*term_months / (amount*12 + existing_debt*term_months).
  cobertura_servicio_deuda_x10000 INTEGER GENERATED ALWAYS AS (
    CASE WHEN (monto_solicitado_centavos * 12 + deuda_vigente_anual_centavos * plazo_meses) = 0 THEN 0
    ELSE ROUND(
      (utilidad_neta_centavos * plazo_meses * 10000.0)
      / (monto_solicitado_centavos * 12 + deuda_vigente_anual_centavos * plazo_meses)
    )
    END
  ) STORED,

  relacion_monto_ventas_x10000 INTEGER GENERATED ALWAYS AS (
    CASE WHEN ventas_anuales_centavos = 0 THEN 0
    ELSE ROUND((monto_solicitado_centavos * 10000.0) / ventas_anuales_centavos)
    END
  ) STORED
  -- seniority_months is not a generated column: it is months_operation as-is
  -- (passthrough), it is already the exact source, there is nothing to derive.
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
  -- Questionnaire 1.3 (part 2): audit snapshot. A decision ALWAYS reflects
  -- the indicators as they were at the moment of issuance, even if the request
  -- is corrected later -- that's why this is persisted JSON (a copy), never a
  -- live JOIN against the generated columns of requests. Section 5.6 does not
  -- contemplate request editing today, but the schema is already prepared for
  -- if that flow existed later.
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
  -- G3, at the database level: the recommended amount can never exceed the
  -- requested amount or the applicable policy cap recorded in the row.
  -- The comparison epsilon is kept in REAL (SQLite CHECK cannot invoke
  -- decimal.js), documented explicitly here rather than assumed.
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

CREATE INDEX IF NOT EXISTS idx_eventos_session ON eventos_observabilidad(session_id);
CREATE INDEX IF NOT EXISTS idx_dictamenes_solicitud ON dictamenes(id_solicitud);
`;
