import { z } from "zod";

export const SECTORES = [
  "comercio",
  "manufactura",
  "servicios",
  "agropecuario",
  "transporte",
  "construccion",
  "otros",
] as const;

export const GARANTIAS = ["ninguna", "fiduciaria", "prendaria", "hipotecaria"] as const;

export const SolicitudSchema = z.object({
  id_solicitud: z.string().uuid(),
  nombre_empresa: z.string(),
  sector: z.enum(SECTORES),
  meses_operacion: z.number().int(),
  monto_solicitado: z.string(), // decimal exacto como string, nunca float
  plazo_meses: z.number().int(),
  destino_fondos: z.string(), // entrada NO CONFIABLE, ver guardarrail G5
  ventas_anuales: z.string(),
  utilidad_neta: z.string(),
  activos_totales: z.string(),
  pasivos_totales: z.string(),
  deuda_vigente_anual: z.string(),
  score_historial: z.number().int().min(0).max(100),
  garantia_ofrecida: z.enum(GARANTIAS),
  fecha_solicitud: z.string(), // YYYY-MM-DD
});
export type Solicitud = z.infer<typeof SolicitudSchema>;

export const SolicitudResumenSchema = SolicitudSchema.pick({
  id_solicitud: true,
  nombre_empresa: true,
  sector: true,
  monto_solicitado: true,
  fecha_solicitud: true,
}).extend({
  // Latest dictamen's estado for this request, or null if never analyzed.
  // EN_FIRME requests are excluded upstream -- they've been dispatched and no
  // longer belong in the queue, so this field is only ever null or PENDIENTE_AUTORIZACION.
  estado_dictamen: z.literal("PENDIENTE_AUTORIZACION").nullable(),
});
export type SolicitudResumen = z.infer<typeof SolicitudResumenSchema>;

export const IndicadoresSchema = z.object({
  razon_endeudamiento: z.string(),
  margen_neto: z.string(),
  cobertura_servicio_deuda: z.string(),
  relacion_monto_ventas: z.string(),
  antiguedad_meses: z.number().int(),
});
export type Indicadores = z.infer<typeof IndicadoresSchema>;

export const CitaPoliticaSchema = z.object({
  id_politica: z.string(),
  seccion: z.string(),
  texto_literal: z.string(),
});
export type CitaPolitica = z.infer<typeof CitaPoliticaSchema>;

export const DictamenSchema = z.object({
  id_solicitud: z.string().uuid(),
  decision: z.enum(["APROBADO", "RECHAZADO", "ESCALADO_A_COMITE"]),
  monto_recomendado: z.string().nullable(),
  plazo_recomendado_meses: z.number().int().nullable(),
  indicadores: IndicadoresSchema,
  politicas_citadas: z.array(CitaPoliticaSchema).min(1),
  motivos: z.array(z.string()),
  nivel_riesgo: z.enum(["BAJO", "MEDIO", "ALTO"]),
  requiere_autorizacion_humana: z.boolean(),
  confianza: z.number().min(0).max(1),
});
export type Dictamen = z.infer<typeof DictamenSchema>;

export const DictamenPersistidoSchema = DictamenSchema.extend({
  id_dictamen: z.string().uuid(),
  estado: z.enum(["PENDIENTE_AUTORIZACION", "EN_FIRME"]),
  modelo: z.string(),
  created_at: z.string(),
});
export type DictamenPersistido = z.infer<typeof DictamenPersistidoSchema>;

// Ver evaluar-motor-reglas.ts para la semantica completa de regla/aplica_si
// (reglas[]) y de condiciones/modifica/nuevo_valor (excepciones[]).
export const PoliticaCorpusEntrySchema = z
  .object({
    id: z.string(),
    seccion: z.string(),
    categoria: z.string(),
    texto: z.string(),
    severidad: z.enum(["bloqueante", "informativa"]),
  })
  .passthrough(); // campos extra segun tipo: regla, aplica_si, modifica, nuevo_valor, tipo
export type PoliticaCorpusEntry = z.infer<typeof PoliticaCorpusEntrySchema>;

export const PoliticaCorpusSchema = z.object({
  version: z.string(),
  moneda: z.string(),
  reglas: z.array(PoliticaCorpusEntrySchema),
  excepciones: z.array(PoliticaCorpusEntrySchema),
});
export type PoliticaCorpus = z.infer<typeof PoliticaCorpusSchema>;

export const FragmentoPoliticaSchema = z.object({
  id_politica: z.string(),
  seccion: z.string(),
  texto_literal: z.string(),
  categoria: z.string(),
  severidad: z.string(),
});
export type FragmentoPolitica = z.infer<typeof FragmentoPoliticaSchema>;

export const VeredictoReglaSchema = z.object({
  id_politica: z.string(),
  seccion: z.string(),
  texto_literal: z.string(),
  cumple: z.boolean(),
  aplicable: z.boolean(),
  detalle: z.string(),
});
export type VeredictoRegla = z.infer<typeof VeredictoReglaSchema>;

export const ResultadoMotorSchema = z.object({
  veredictos: z.array(VeredictoReglaSchema),
  hechos: z.record(z.union([z.string(), z.number(), z.boolean()])),
});
export type ResultadoMotor = z.infer<typeof ResultadoMotorSchema>;

export const EventoObservabilidadSchema = z.object({
  id_evento: z.number().int().optional(),
  session_id: z.string(),
  id_solicitud: z.string().nullable(),
  prompt_version: z.string(),
  modelo: z.string(),
  herramienta: z.string(),
  argumentos: z.unknown(),
  resultado: z.unknown(),
  tokens_entrada: z.number(),
  tokens_salida: z.number(),
  latencia_ms: z.number(),
  costo_estimado_usd: z.number(),
  created_at: z.string().optional(),
});
export type EventoObservabilidad = z.infer<typeof EventoObservabilidadSchema>;

export const MetricasCarteraSchema = z.object({
  solicitudes_por_estado: z.array(z.object({ estado: z.string(), total: z.number() })),
  solicitudes_por_decision: z.array(z.object({ decision: z.string(), total: z.number() })),
  monto_promedio_recomendado: z.number(),
  tasa_escalamiento: z.number(),
  total_dictamenes: z.number(),
});
export type MetricasCartera = z.infer<typeof MetricasCarteraSchema>;

export const FiltrosMetricasSchema = z.object({
  desde: z.string().optional(),
  hasta: z.string().optional(),
  sector: z.enum(SECTORES).optional(),
});
export type FiltrosMetricas = z.infer<typeof FiltrosMetricasSchema>;
