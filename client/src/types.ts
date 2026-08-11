// Espejo de los tipos del servidor (server/src/types.ts). Se duplican a
// proposito en vez de compartir un paquete: es un MVP de un solo repo por
// lado, y compartir tipos entre server/client agregaria un monorepo/build
// step que no aporta nada a la demostracion.

export type Indicadores = {
  razon_endeudamiento: string;
  margen_neto: string;
  cobertura_servicio_deuda: string;
  relacion_monto_ventas: string;
  antiguedad_meses: number;
};

export type CitaPolitica = {
  id_politica: string;
  seccion: string;
  texto_literal: string;
};

export type Dictamen = {
  id_solicitud: string;
  decision: "APROBADO" | "RECHAZADO" | "ESCALADO_A_COMITE";
  monto_recomendado: string | null;
  plazo_recomendado_meses: number | null;
  indicadores: Indicadores;
  politicas_citadas: CitaPolitica[];
  motivos: string[];
  nivel_riesgo: "BAJO" | "MEDIO" | "ALTO";
  requiere_autorizacion_humana: boolean;
  confianza: number;
};

export type Solicitud = {
  id_solicitud: string;
  nombre_empresa: string;
  sector: string;
  monto_solicitado: string;
  fecha_solicitud: string;
};

export type PasoHerramienta = {
  herramienta: string;
  argumentos: unknown;
  resultado: unknown;
  tokens_entrada?: number;
  tokens_salida?: number;
  latencia_ms?: number;
  costo_estimado_usd?: number;
};

export type Metricas = {
  solicitudes_por_estado: { estado: string; total: number }[];
  solicitudes_por_decision: { decision: string; total: number }[];
  monto_promedio_recomendado: number;
  tasa_escalamiento: number;
  total_dictamenes: number;
};

// Salida del motor de reglas generico (server/src/motor_reglas.ts). Un
// veredicto por cada politica de tipo "deterministica" del corpus,
// evaluada en codigo contra el corpus JSON (reglas[]/excepciones[]) --
// nunca decide el dictamen, solo se inyecta como contexto para el LLM.
export type VeredictoRegla = {
  id_politica: string;
  seccion: string;
  texto_literal: string;
  cumple: boolean;
  aplicable: boolean;
  detalle: string;
};

export type ResultadoMotor = {
  veredictos: VeredictoRegla[];
  hechos: Record<string, string | number | boolean>;
};

export type DictamenPersistido = Dictamen & {
  id_dictamen: string;
  estado: string;
  modelo: string;
  created_at: string;
};
