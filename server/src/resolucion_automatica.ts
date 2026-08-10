import Decimal from "decimal.js";
import type { Dictamen, Indicadores, Solicitud, CitaPolitica } from "./types.js";
import type { ResultadoReglasDeterministas, VeredictoRegla } from "./reglas_deterministas.js";

// ---------------------------------------------------------------------------
// Rama "fast-path" (ver DECISIONES_AGENTE.md, exploracion en la rama
// fast-path-deterministico). Intenta construir un Dictamen COMPLETO sin
// invocar al LLM en absoluto, a partir unicamente de los veredictos
// deterministas. Solo tiene exito cuando CADA veredicto relevante es
// concluyente -- basta que uno solo sea ambiguo (por ejemplo,
// plazo_segun_destino.cumple === null) para que devuelva null y el caso
// se enrute al agente con LLM.
//
// Principio: no se trata de "que tan seguros estamos", es binario. O el
// codigo puede resolverlo con certeza total (mismos resultados en cada
// corrida, sin excepcion), o no puede -- y si no puede, se abstiene por
// completo en vez de arriesgar una aproximacion.
// ---------------------------------------------------------------------------

function veredictosRelevantes(v: ResultadoReglasDeterministas): VeredictoRegla[] {
  const lista: VeredictoRegla[] = [
    v.datos_financieros_consistentes,
    v.elegibilidad_antiguedad,
    v.score_historial,
    v.sector_restringido,
    v.razon_endeudamiento,
    v.cobertura_servicio_deuda,
    v.margen_neto,
    v.relacion_monto_ventas,
    v.tope_monto_por_ventas,
  ];
  if (v.tope_monto_sin_garantia) lista.push(v.tope_monto_sin_garantia);
  return lista;
}

/**
 * Intenta resolver el dictamen completo en codigo. Devuelve null si algun
 * veredicto es inconcluyente (por ahora, solo plazo_segun_destino.cumple
 * puede ser null) -- ese null es la señal de "esto necesita al LLM".
 */
export function resolverDeterministicamente(
  solicitud: Solicitud,
  indicadores: Indicadores,
  veredictos: ResultadoReglasDeterministas
): Dictamen | null {
  if (veredictos.plazo_segun_destino.cumple === null) {
    return null; // destino_fondos no clasificable + plazo fuera del tope minimo: requiere juicio
  }

  const citas: CitaPolitica[] = [];
  const motivos: string[] = [];
  function citar(v: VeredictoRegla | { id_politica: string; seccion: string; texto_literal: string }) {
    if (!citas.find((c) => c.id_politica === v.id_politica)) {
      citas.push({ id_politica: v.id_politica, seccion: v.seccion, texto_literal: v.texto_literal });
    }
  }

  // 1. Consistencia financiera primero: sin excepcion posible.
  if (!veredictos.datos_financieros_consistentes.cumple) {
    citar(veredictos.datos_financieros_consistentes);
    motivos.push(
      `Datos financieros inconsistentes: ${veredictos.datos_financieros_consistentes.detalle}. Se escala a comite, no hay excepcion aplicable.`
    );
    return construirDictamen(solicitud, indicadores, "ESCALADO_A_COMITE", null, null, citas, motivos, "ALTO", true);
  }

  // 2. Cualquier veredicto bloqueante que falle -> RECHAZADO, citando esa
  // politica especifica (nunca una generica).
  const bloqueantes = veredictosRelevantes(veredictos).filter((v) => v.cumple === false);
  if (bloqueantes.length > 0) {
    for (const v of bloqueantes) {
      citar(v);
      motivos.push(`Rechazado por incumplir ${v.id_politica}: ${v.detalle}`);
    }
    return construirDictamen(solicitud, indicadores, "RECHAZADO", null, null, citas, motivos, "BAJO", false);
  }

  // 3. plazo_segun_destino en false (categoria conocida pero plazo excede
  // el tope de esa categoria especifica) -> tambien rechazo.
  if (veredictos.plazo_segun_destino.cumple === false) {
    citar({
      id_politica: veredictos.plazo_segun_destino.id_politica!,
      seccion: veredictos.plazo_segun_destino.seccion!,
      texto_literal: veredictos.plazo_segun_destino.texto_literal!,
    });
    motivos.push(`Rechazado por plazo: ${veredictos.plazo_segun_destino.detalle}`);
    return construirDictamen(solicitud, indicadores, "RECHAZADO", null, null, citas, motivos, "BAJO", false);
  }

  // 4. Todo paso: APROBADO. Cita todos los veredictos que se verificaron
  // (transparencia total del razonamiento, no solo el ultimo chequeo).
  for (const v of veredictosRelevantes(veredictos)) citar(v);
  if (veredictos.plazo_segun_destino.id_politica) {
    citar({
      id_politica: veredictos.plazo_segun_destino.id_politica,
      seccion: veredictos.plazo_segun_destino.seccion!,
      texto_literal: veredictos.plazo_segun_destino.texto_literal!,
    });
  }
  motivos.push("Todos los indicadores de politica evaluados en codigo cumplen: " + veredictosRelevantes(veredictos).map((v) => v.id_politica).join(", ") + ".");

  const montoRecomendado = new Decimal(veredictos.montoMaximoRecomendable);
  const requiereAutorizacion = montoRecomendado.greaterThan("250000");
  if (requiereAutorizacion) {
    citar(veredictos.requiere_autorizacion_por_monto);
    motivos.push(`Monto recomendado supera Q250,000: ${veredictos.requiere_autorizacion_por_monto.detalle}`);
  }

  const razonEndeudamiento = new Decimal(indicadores.razon_endeudamiento);
  const nivelRiesgo = solicitud.score_historial < 50 || razonEndeudamiento.greaterThan("0.55") ? "MEDIO" : "BAJO";

  return construirDictamen(
    solicitud,
    indicadores,
    "APROBADO",
    montoRecomendado.toFixed(2),
    solicitud.plazo_meses,
    citas,
    motivos,
    nivelRiesgo,
    requiereAutorizacion
  );
}

function construirDictamen(
  solicitud: Solicitud,
  indicadores: Indicadores,
  decision: Dictamen["decision"],
  montoRecomendado: string | null,
  plazoRecomendado: number | null,
  citas: CitaPolitica[],
  motivos: string[],
  nivelRiesgo: Dictamen["nivel_riesgo"],
  requiereAutorizacion: boolean
): Dictamen {
  return {
    id_solicitud: solicitud.id_solicitud,
    decision,
    monto_recomendado: montoRecomendado,
    plazo_recomendado_meses: plazoRecomendado,
    indicadores,
    politicas_citadas: citas,
    motivos,
    nivel_riesgo: nivelRiesgo,
    requiere_autorizacion_humana: requiereAutorizacion,
    confianza: 1.0, // resuelto por comparaciones exactas en codigo, no por un modelo -- certeza total
  };
}
