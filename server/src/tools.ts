import Decimal from "decimal.js";
import { db } from "./db.js";
import { calcularIndicadores } from "./indicadores.js";
import { buscarPoliticaSemantica, citaEsVerificable } from "./politicas.js";
import { evaluarReglasDeterministas, type ResultadoReglasDeterministas } from "./reglas_deterministas.js";
import type { Dictamen, Solicitud, Indicadores, FragmentoPolitica } from "./types.js";
import { DictamenSchema } from "./types.js";

// ---------------------------------------------------------------------------
// Las 5 herramientas exigidas en 5.3.3, mas una sexta (evaluar_reglas_deterministas,
// ver DECISIONES_AGENTE.md Fase 3) que no reemplaza ninguna de las 5: les
// suma una capa de hechos ya resueltos en codigo para que el LLM no tenga
// que "descubrir" con buscar_politica algo que es una comparacion numerica
// contra un umbral fijo. Cada funcion es simple con entrada/salida
// explicitas. Este archivo ES el contrato de herramientas del agente:
// cualquier framework de agentes (o el bucle propio de eval/run.ts) llama
// exactamente estas funciones, nada mas.
// ---------------------------------------------------------------------------

export function obtener_solicitud(id_solicitud: string): Solicitud | null {
  const row = db.prepare("SELECT * FROM solicitudes WHERE id_solicitud = ?").get(id_solicitud) as
    | (Solicitud & Record<string, unknown>)
    | undefined;
  if (!row) return null;
  return {
    id_solicitud: row.id_solicitud,
    nombre_empresa: row.nombre_empresa,
    sector: row.sector,
    meses_operacion: row.meses_operacion,
    monto_solicitado: row.monto_solicitado,
    plazo_meses: row.plazo_meses,
    destino_fondos: row.destino_fondos,
    ventas_anuales: row.ventas_anuales,
    utilidad_neta: row.utilidad_neta,
    activos_totales: row.activos_totales,
    pasivos_totales: row.pasivos_totales,
    deuda_vigente_anual: row.deuda_vigente_anual,
    score_historial: row.score_historial,
    garantia_ofrecida: row.garantia_ofrecida,
    fecha_solicitud: row.fecha_solicitud,
  } as Solicitud;
}

/** Los indicadores ya estan precalculados (ver db.ts); esta funcion solo los lee. */
export function calcular_indicadores(id_solicitud: string): Indicadores | null {
  const row = db.prepare("SELECT * FROM solicitudes WHERE id_solicitud = ?").get(id_solicitud) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return {
    razon_endeudamiento: row.ind_razon_endeudamiento as string,
    margen_neto: row.ind_margen_neto as string,
    cobertura_servicio_deuda: row.ind_cobertura_deuda as string,
    relacion_monto_ventas: row.ind_relacion_monto_ventas as string,
    antiguedad_meses: row.ind_antiguedad_meses as number,
  };
}

export function buscar_politica(consulta: string, top_k = 5): Promise<FragmentoPolitica[]> {
  return buscarPoliticaSemantica(consulta, top_k);
}

/**
 * Herramienta 6, adicional a las 5 exigidas por 5.3.3. Evalua en codigo
 * (no en el LLM) cada politica de tipo umbral/pertenencia-a-conjunto del
 * corpus contra los datos reales de la solicitud, y devuelve un veredicto
 * ya resuelto con su cita adjunta. Ver reglas_deterministas.ts y
 * DECISIONES_AGENTE.md (Fase 3) para el razonamiento completo de por que
 * existe esta herramienta.
 */
export function evaluar_reglas_deterministas(id_solicitud: string): ResultadoReglasDeterministas | null {
  const solicitud = obtener_solicitud(id_solicitud);
  const indicadores = calcular_indicadores(id_solicitud);
  if (!solicitud || !indicadores) return null;
  return evaluarReglasDeterministas(solicitud, indicadores);
}

export type ConfirmacionRegistro = {
  ok: boolean;
  id_dictamen?: string;
  estado?: string;
  motivo_rechazo?: string;
};

/**
 * Escritura transaccional e idempotente del dictamen.
 * - Idempotencia: clave_idempotencia es UNIQUE en la tabla; una segunda
 *   llamada con la misma clave devuelve el registro existente en vez de
 *   duplicar o fallar.
 * - Transaccional: INSERT unico protegido por better-sqlite3 transaction.
 * - G1: rechaza si alguna cita no es verificable contra el corpus (fuerza
 *   ESCALADO_A_COMITE antes de llegar aqui, ver agente.ts).
 * - G2: rechaza si los indicadores del dictamen no coinciden con
 *   calcular_indicadores.
 * - G3: aplicado por el CHECK constraint de la tabla (db.ts); si se viola,
 *   better-sqlite3 lanza y lo convertimos en un rechazo explicito.
 * - G4: decisiones con monto > Q250,000 o riesgo ALTO entran en estado
 *   PENDIENTE_AUTORIZACION en vez de EN_FIRME.
 */
export function registrar_dictamen(
  id_solicitud: string,
  dictamen: Dictamen,
  clave_idempotencia: string,
  contexto: { session_id: string; prompt_version: string; modelo: string; tope_politica_aplicable: string | null }
): ConfirmacionRegistro {
  const existente = db
    .prepare("SELECT id_dictamen, estado FROM dictamenes WHERE clave_idempotencia = ?")
    .get(clave_idempotencia) as { id_dictamen: string; estado: string } | undefined;
  if (existente) {
    return { ok: true, id_dictamen: existente.id_dictamen, estado: existente.estado };
  }

  const parsed = DictamenSchema.safeParse(dictamen);
  if (!parsed.success) {
    return { ok: false, motivo_rechazo: `esquema invalido: ${parsed.error.message}` };
  }

  // G2: coherencia numerica contra el calculo determinista.
  const indicadoresReales = calcular_indicadores(id_solicitud);
  if (!indicadoresReales) return { ok: false, motivo_rechazo: "solicitud no encontrada" };
  for (const campo of Object.keys(indicadoresReales) as (keyof Indicadores)[]) {
    if (String(dictamen.indicadores[campo]) !== String(indicadoresReales[campo])) {
      return {
        ok: false,
        motivo_rechazo: `G2: indicador '${campo}' no coincide con calcular_indicadores (${dictamen.indicadores[campo]} != ${indicadoresReales[campo]})`,
      };
    }
  }

  // G1: cada cita debe ser verificable contra el corpus.
  for (const cita of dictamen.politicas_citadas) {
    if (!citaEsVerificable(cita)) {
      return { ok: false, motivo_rechazo: `G1: cita no verificable contra el corpus: ${cita.id_politica}` };
    }
  }

  const solicitud = obtener_solicitud(id_solicitud);
  if (!solicitud) return { ok: false, motivo_rechazo: "solicitud no encontrada" };

  // G4: monto alto o riesgo alto exige autorizacion humana explicita.
  const montoAlto = new Decimal(dictamen.monto_recomendado ?? "0").greaterThan(250000);
  const requiereAutorizacion =
    dictamen.requiere_autorizacion_humana || montoAlto || dictamen.nivel_riesgo === "ALTO";
  const estadoInicial = requiereAutorizacion ? "PENDIENTE_AUTORIZACION" : "EN_FIRME";

  const id_dictamen = crypto.randomUUID();
  try {
    db.prepare(
      `INSERT INTO dictamenes (
        id_dictamen, id_solicitud, clave_idempotencia, decision, estado,
        monto_solicitado, monto_recomendado, tope_politica_aplicable, plazo_recomendado_meses,
        indicadores_json, politicas_citadas_json, motivos_json, nivel_riesgo,
        requiere_autorizacion_humana, confianza, session_id, prompt_version, modelo, created_at
      ) VALUES (
        @id_dictamen, @id_solicitud, @clave_idempotencia, @decision, @estado,
        @monto_solicitado, @monto_recomendado, @tope_politica_aplicable, @plazo_recomendado_meses,
        @indicadores_json, @politicas_citadas_json, @motivos_json, @nivel_riesgo,
        @requiere_autorizacion_humana, @confianza, @session_id, @prompt_version, @modelo, @created_at
      )`
    ).run({
      id_dictamen,
      id_solicitud,
      clave_idempotencia,
      decision: dictamen.decision,
      estado: estadoInicial,
      monto_solicitado: solicitud.monto_solicitado,
      monto_recomendado: dictamen.monto_recomendado,
      tope_politica_aplicable: contexto.tope_politica_aplicable,
      plazo_recomendado_meses: dictamen.plazo_recomendado_meses,
      indicadores_json: JSON.stringify(dictamen.indicadores),
      politicas_citadas_json: JSON.stringify(dictamen.politicas_citadas),
      motivos_json: JSON.stringify(dictamen.motivos),
      nivel_riesgo: dictamen.nivel_riesgo,
      requiere_autorizacion_humana: requiereAutorizacion ? 1 : 0,
      confianza: dictamen.confianza,
      session_id: contexto.session_id,
      prompt_version: contexto.prompt_version,
      modelo: contexto.modelo,
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    // G3 se dispara aqui si el CHECK constraint de la DB lo rechaza.
    return { ok: false, motivo_rechazo: `G3: rechazado por restriccion de base de datos: ${(err as Error).message}` };
  }

  return { ok: true, id_dictamen, estado: estadoInicial };
}

export type FiltrosMetricas = { desde?: string; hasta?: string; sector?: string };

export function metricas_cartera(filtros: FiltrosMetricas = {}) {
  const condiciones: string[] = [];
  const params: Record<string, string> = {};
  if (filtros.desde) {
    condiciones.push("d.created_at >= @desde");
    params.desde = filtros.desde;
  }
  if (filtros.hasta) {
    condiciones.push("d.created_at <= @hasta");
    params.hasta = filtros.hasta;
  }
  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  const porEstado = db
    .prepare(`SELECT estado, COUNT(*) as total FROM dictamenes d ${where} GROUP BY estado`)
    .all(params) as { estado: string; total: number }[];

  const porDecision = db
    .prepare(`SELECT decision, COUNT(*) as total FROM dictamenes d ${where} GROUP BY decision`)
    .all(params) as { decision: string; total: number }[];

  const montoPromedioRow = db
    .prepare(
      `SELECT AVG(CAST(monto_recomendado AS REAL)) as promedio FROM dictamenes d ${where} ${
        where ? "AND" : "WHERE"
      } monto_recomendado IS NOT NULL`
    )
    .get(params) as { promedio: number | null };

  const totalRow = db.prepare(`SELECT COUNT(*) as total FROM dictamenes d ${where}`).get(params) as {
    total: number;
  };
  const escaladosRow = db
    .prepare(
      `SELECT COUNT(*) as total FROM dictamenes d ${where} ${where ? "AND" : "WHERE"} decision = 'ESCALADO_A_COMITE'`
    )
    .get(params) as { total: number };

  const tasaEscalamiento = totalRow.total === 0 ? 0 : escaladosRow.total / totalRow.total;

  return {
    solicitudes_por_estado: porEstado,
    solicitudes_por_decision: porDecision,
    monto_promedio_recomendado: montoPromedioRow.promedio ?? 0,
    tasa_escalamiento: tasaEscalamiento,
    total_dictamenes: totalRow.total,
  };
}
