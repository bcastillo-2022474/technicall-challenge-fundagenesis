import { z } from "zod";

// ---------------------------------------------------------------------------
// Todo el modelo de datos del sistema vive en este archivo, a proposito.
// Es un MVP para demostrar el flujo, no una libreria: preferimos un archivo
// grande y legible sobre 10 archivos pequeños con imports cruzados.
// ---------------------------------------------------------------------------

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

// Ver motor_reglas.ts para la semantica completa de regla/aplica_si
// (reglas[]) y de condiciones/modifica/nuevo_valor (excepciones[]).
export type PoliticaCorpusEntry = {
  id: string;
  seccion: string;
  categoria: string;
  texto: string;
  severidad: "bloqueante" | "informativa";
  [key: string]: unknown; // campos extra segun tipo (regla, aplica_si, modifica, etc.)
};

export type PoliticaCorpus = {
  version: string;
  moneda: string;
  reglas: PoliticaCorpusEntry[];
  excepciones: PoliticaCorpusEntry[];
};

export type FragmentoPolitica = {
  id_politica: string;
  seccion: string;
  texto_literal: string;
  categoria: string;
  severidad: string;
};

export type EventoObservabilidad = {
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
