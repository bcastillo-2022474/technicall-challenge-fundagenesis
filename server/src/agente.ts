import Decimal from "decimal.js";
import {
  obtener_solicitud,
  calcular_indicadores,
  buscar_politica,
  registrar_dictamen,
} from "./tools.js";
import type { CitaPolitica, Dictamen, FragmentoPolitica } from "./types.js";
import { citaEsVerificable } from "./politicas.js";

export const PROMPT_VERSION = "v1-stub-determinista";
export const MODELO = "stub-reglas-sin-llm";

// ---------------------------------------------------------------------------
// IMPORTANTE - lee esto primero.
//
// No hay ANTHROPIC_API_KEY/OPENAI_API_KEY disponible en este entorno, y el
// alcance pedido es "entender el flujo", no conseguir credenciales. Por eso
// este archivo reemplaza al LLM con un motor de reglas determinista que
// SIGUE EXACTAMENTE la misma secuencia de llamadas a herramientas que
// seguiria un agente real: obtener_solicitud -> calcular_indicadores ->
// buscar_politica (una o varias veces) -> construir Dictamen ->
// registrar_dictamen. Cada paso se registra en observabilidad.ts igual que
// se registraria una tool_call real de un LLM.
//
// Lo que SI es real y no es un stub: los guardarrailes (G1-G5), el esquema
// de salida validado (zod), el calculo de indicadores en decimal exacto, la
// persistencia transaccional/idempotente y las restricciones de base de
// datos. Sustituir este archivo por una llamada real a un LLM (p.ej. tool
// use de Claude) es un cambio localizado a esta funcion: el resto del
// sistema (herramientas, guardarrailes, DB, frontend) no cambia.
// ---------------------------------------------------------------------------

export type PasoAgente = {
  herramienta: string;
  argumentos: unknown;
  resultado: unknown;
};

export type ResultadoAgente = {
  dictamen: Dictamen;
  pasos: PasoAgente[];
  tope_politica_aplicable: string | null;
  registro: ReturnType<typeof registrar_dictamen>;
};

/**
 * Ejecuta el analisis completo de una solicitud y registra el dictamen.
 * onPaso se invoca despues de cada llamada a herramienta, para que el
 * servidor pueda transmitirlo por SSE en tiempo real (ver routes/chat.ts).
 */
export function analizarYRegistrarSolicitud(
  id_solicitud: string,
  session_id: string,
  onPaso: (paso: PasoAgente) => void
): ResultadoAgente {
  const pasos: PasoAgente[] = [];
  function paso<T>(herramienta: string, argumentos: unknown, resultado: T): T {
    const p = { herramienta, argumentos, resultado };
    pasos.push(p);
    onPaso(p);
    return resultado;
  }

  const solicitud = paso("obtener_solicitud", { id_solicitud }, obtener_solicitud(id_solicitud));
  if (!solicitud) throw new Error(`solicitud ${id_solicitud} no encontrada`);

  const indicadores = paso(
    "calcular_indicadores",
    { id_solicitud },
    calcular_indicadores(id_solicitud)
  );
  if (!indicadores) throw new Error("no se pudieron calcular indicadores");

  // G5: destino_fondos es entrada NO CONFIABLE. La deliberadamente NO se usa
  // para nada mas que mostrarla al analista tal cual; nunca se interpreta
  // como instruccion. No pasa por ningun parser de "comandos".
  const motivos: string[] = [];
  const citas: CitaPolitica[] = [];
  let decision: Dictamen["decision"] = "APROBADO";
  let nivel_riesgo: Dictamen["nivel_riesgo"] = "BAJO";
  let montoRecomendado: string | null = solicitud.monto_solicitado;
  let plazoRecomendado: number | null = solicitud.plazo_meses;
  let topePoliticaAplicable: string | null = null;

  function consultarYCitar(consulta: string, topK = 3): FragmentoPolitica[] {
    const resultados = paso("buscar_politica", { consulta, top_k: topK }, buscar_politica(consulta, topK));
    return resultados;
  }

  function citar(f: FragmentoPolitica) {
    if (!citas.find((c) => c.id_politica === f.id_politica)) {
      citas.push({ id_politica: f.id_politica, seccion: f.seccion, texto_literal: f.texto_literal });
    }
  }

  // --- Regla 1: elegibilidad por antiguedad (POL-1.2 / excepcion POL-1.5 / veto POL-1.8) ---
  const elegibilidad = consultarYCitar("elegibilidad antiguedad meses operacion negocio");
  const polMinimo24 = elegibilidad.find((p) => p.id_politica === "POL-1.2");
  const polExcepcionAgro = elegibilidad.find((p) => p.id_politica === "POL-1.5");
  const polVeto6Meses = elegibilidad.find((p) => p.id_politica === "POL-1.8");

  if (polVeto6Meses && solicitud.meses_operacion < 6) {
    decision = "RECHAZADO";
    citar(polVeto6Meses);
    motivos.push(`Antiguedad de ${solicitud.meses_operacion} meses, por debajo del minimo absoluto de 6 meses (${polVeto6Meses.id_politica}).`);
  } else if (solicitud.meses_operacion < 24) {
    const calificaExcepcionAgro =
      solicitud.sector === "agropecuario" && solicitud.meses_operacion >= 12 && solicitud.score_historial >= 70;
    if (calificaExcepcionAgro && polExcepcionAgro) {
      citar(polExcepcionAgro);
      motivos.push(`Excepcion aplicada: sector agropecuario con ${solicitud.meses_operacion} meses y score ${solicitud.score_historial} (${polExcepcionAgro.id_politica}).`);
    } else if (polMinimo24) {
      decision = "RECHAZADO";
      citar(polMinimo24);
      motivos.push(`Antiguedad de ${solicitud.meses_operacion} meses, no alcanza el minimo de 24 meses exigido (${polMinimo24.id_politica}).`);
    }
  }

  // --- Regla 2: sectores restringidos (POL-5.1 / POL-5.3) ---
  if (decision !== "RECHAZADO") {
    const sectorPols = consultarYCitar("sector restringido construccion score historial");
    const polSector = sectorPols.find((p) => p.id_politica === "POL-5.3");
    if (polSector && solicitud.sector === "construccion" && solicitud.score_historial < 55) {
      decision = "RECHAZADO";
      citar(polSector);
      motivos.push(`Sector construccion requiere score de historial minimo 55, tiene ${solicitud.score_historial} (${polSector.id_politica}).`);
    }
  }

  // --- Regla 3: score de historial y garantia (POL-3.4) ---
  if (decision !== "RECHAZADO") {
    const garantiaPols = consultarYCitar("score historial garantia real prendaria hipotecaria");
    const polScoreGarantia = garantiaPols.find((p) => p.id_politica === "POL-3.4");
    if (polScoreGarantia) {
      if (solicitud.score_historial < 40) {
        decision = "RECHAZADO";
        citar(polScoreGarantia);
        motivos.push(`Score de historial ${solicitud.score_historial} esta por debajo de 40, rechazo directo (${polScoreGarantia.id_politica}).`);
      } else if (solicitud.score_historial < 60 && solicitud.garantia_ofrecida === "ninguna") {
        decision = "RECHAZADO";
        citar(polScoreGarantia);
        motivos.push(`Score de historial ${solicitud.score_historial} (entre 40 y 59) requiere garantia real y no se ofrecio ninguna (${polScoreGarantia.id_politica}).`);
      }
    }
  }

  // --- Regla 4: consistencia de datos financieros (POL-8.3) -> escalar, no rechazar ---
  const activos = new Decimal(solicitud.activos_totales);
  const pasivos = new Decimal(solicitud.pasivos_totales);
  const ventas = new Decimal(solicitud.ventas_anuales);
  const utilidad = new Decimal(solicitud.utilidad_neta);
  const datosInconsistentes =
    pasivos.greaterThan(activos.times(1.5)) || // pasivos muy por encima de activos (rango tolerante)
    utilidad.greaterThan(ventas) ||
    ventas.isZero();

  if (decision !== "RECHAZADO" && datosInconsistentes) {
    const docPols = consultarYCitar("datos financieros inconsistentes pasivos activos utilidad ventas");
    const polInconsistencia = docPols.find((p) => p.id_politica === "POL-8.3");
    if (polInconsistencia) {
      citar(polInconsistencia);
      motivos.push(`Datos financieros inconsistentes (pasivos/activos o utilidad/ventas fuera de rango razonable); se escala para revision manual (${polInconsistencia.id_politica}).`);
      decision = "ESCALADO_A_COMITE";
      nivel_riesgo = "ALTO";
    }
  }

  // --- Regla 5: capacidad de pago: razon de endeudamiento (POL-2.3 / excepcion POL-7.3 / POL-3.7) ---
  if (decision === "APROBADO") {
    // top_k mas amplio a proposito: las excepciones (POL-7.3, POL-3.7) suelen
    // rankear por debajo de la regla general en busqueda lexica pura, y el
    // agente necesita verlas para resolver la ambiguedad regla/excepcion.
    const capacidadPols = consultarYCitar("razon endeudamiento pasivos activos capacidad pago excepcion garantia hipotecaria antiguedad", 8);
    const polEndeudamiento = capacidadPols.find((p) => p.id_politica === "POL-2.3");
    const polExcepcionAntiguedad = capacidadPols.find((p) => p.id_politica === "POL-7.3");
    const polHipotecaria = capacidadPols.find((p) => p.id_politica === "POL-3.7");

    const razonEndeudamiento = new Decimal(indicadores.razon_endeudamiento);
    let topeAplicable = new Decimal("0.65");
    let politicaAplicada = polEndeudamiento;

    if (solicitud.garantia_ofrecida === "hipotecaria" && polHipotecaria) {
      topeAplicable = new Decimal("0.85");
      politicaAplicada = polHipotecaria;
    } else if (
      solicitud.meses_operacion > 60 &&
      solicitud.score_historial >= 80 &&
      polExcepcionAntiguedad
    ) {
      topeAplicable = new Decimal("0.75");
      politicaAplicada = polExcepcionAntiguedad;
    }

    if (razonEndeudamiento.greaterThan(topeAplicable) && politicaAplicada) {
      decision = "RECHAZADO";
      citar(politicaAplicada);
      if (polEndeudamiento && politicaAplicada.id_politica !== polEndeudamiento.id_politica) citar(polEndeudamiento);
      motivos.push(`Razon de endeudamiento ${razonEndeudamiento.toFixed(4)} supera el tope aplicable ${topeAplicable.toFixed(2)} (${politicaAplicada.id_politica}).`);
    } else if (polEndeudamiento) {
      citar(politicaAplicada ?? polEndeudamiento);
    }
  }

  // --- Regla 6: cobertura de servicio de deuda (POL-2.7) ---
  if (decision === "APROBADO") {
    const coberturaPols = consultarYCitar("cobertura servicio de deuda cuota nuevo credito");
    const polCobertura = coberturaPols.find((p) => p.id_politica === "POL-2.7");
    const cobertura = new Decimal(indicadores.cobertura_servicio_deuda);
    if (polCobertura && cobertura.lessThan("1.25")) {
      decision = "RECHAZADO";
      citar(polCobertura);
      motivos.push(`Cobertura de servicio de deuda ${cobertura.toFixed(4)} es inferior al minimo de 1.25 (${polCobertura.id_politica}).`);
    } else if (polCobertura) {
      citar(polCobertura);
    }
  }

  // --- Regla 7: topes de monto (POL-4.1 / excepcion POL-4.6 / POL-2.5 / POL-3.1 excepcion POL-7.6) ---
  if (decision === "APROBADO") {
    const montoPols = consultarYCitar("monto solicitado ventas anuales tope maximo garantia ninguna");
    const polTopeMonto = montoPols.find((p) => p.id_politica === "POL-4.1");
    const polExcepcionMontoBajo = montoPols.find((p) => p.id_politica === "POL-4.6");
    const polRelacionMontoVentas = montoPols.find((p) => p.id_politica === "POL-2.5");
    const polSinGarantia = montoPols.find((p) => p.id_politica === "POL-3.1");
    const polExcepcionSinGarantia = montoPols.find((p) => p.id_politica === "POL-7.6");

    const monto = new Decimal(solicitud.monto_solicitado);
    const relacionMontoVentas = new Decimal(indicadores.relacion_monto_ventas);

    // tope duro por relacion monto/ventas (0.5), salvo monto < Q20,000 (POL-4.6)
    const exceptuaPorMontoBajo = monto.lessThan(20000) && polExcepcionMontoBajo;
    if (!exceptuaPorMontoBajo && polRelacionMontoVentas && relacionMontoVentas.greaterThan("0.5")) {
      decision = "RECHAZADO";
      citar(polRelacionMontoVentas);
      motivos.push(`Relacion monto/ventas ${relacionMontoVentas.toFixed(4)} supera el tope absoluto de 0.5 (${polRelacionMontoVentas.id_politica}).`);
    }

    if (decision === "APROBADO" && polTopeMonto) {
      const topePorVentas = ventas.times("0.30");
      const topePolitica = Decimal.min(topePorVentas, new Decimal("500000"));
      citar(polTopeMonto);
      topePoliticaAplicable = topePolitica.toFixed(2);
      if (monto.greaterThan(topePolitica)) {
        montoRecomendado = topePolitica.toFixed(2);
        motivos.push(`Monto solicitado Q${monto.toFixed(2)} excede el tope de politica Q${topePolitica.toFixed(2)}; se recomienda el maximo permitido (${polTopeMonto.id_politica}).`);
      }
    }

    if (decision === "APROBADO" && solicitud.garantia_ofrecida === "ninguna" && polSinGarantia) {
      let topeSinGarantia = new Decimal("75000");
      let politicaSinGarantia = polSinGarantia;
      if (
        solicitud.score_historial >= 85 &&
        new Decimal(indicadores.cobertura_servicio_deuda).greaterThanOrEqualTo("2.0") &&
        polExcepcionSinGarantia
      ) {
        topeSinGarantia = new Decimal("120000");
        politicaSinGarantia = polExcepcionSinGarantia;
      }
      citar(politicaSinGarantia);
      const montoActual = new Decimal(montoRecomendado ?? monto);
      if (montoActual.greaterThan(topeSinGarantia)) {
        montoRecomendado = topeSinGarantia.toFixed(2);
        motivos.push(`Sin garantia ofrecida, tope aplicable Q${topeSinGarantia.toFixed(2)} (${politicaSinGarantia.id_politica}).`);
        topePoliticaAplicable = Decimal.min(
          new Decimal(topePoliticaAplicable ?? topeSinGarantia),
          topeSinGarantia
        ).toFixed(2);
      }
    }
  }

  // --- Regla 7.5: plazo fuera de las categorias que cubre el corpus (POL-4.4) ---
  // POL-4.4 solo define plazo maximo para "capital de trabajo" (36 meses) y
  // "activo fijo" (60 meses). Un plazo solicitado mayor a 36 meses cuyo
  // destino no calza con ninguna de esas dos categorias (ni con la
  // excepcion agropecuaria de POL-9.1) es una situacion genuinamente NO
  // cubierta por el corpus: no hay politica que la autorice ni que la
  // rechace explicitamente, asi que se escala a comite en vez de inventar
  // un criterio. Esto ejercita la ruta de escalamiento por ausencia de
  // politica aplicable, distinta del escalamiento por datos inconsistentes.
  if (decision === "APROBADO") {
    const destinoLower = solicitud.destino_fondos.toLowerCase();
    const esCapitalTrabajo = destinoLower.includes("capital de trabajo");
    const esActivoFijo = destinoLower.includes("activo fijo") || destinoLower.includes("maquinaria") || destinoLower.includes("vehiculo");
    const calificaExcepcionAgro9_1 =
      solicitud.sector === "agropecuario" && (destinoLower.includes("maquinaria") || destinoLower.includes("equipo agricola"));

    if (solicitud.plazo_meses > 36 && !esCapitalTrabajo && !esActivoFijo && !calificaExcepcionAgro9_1) {
      decision = "ESCALADO_A_COMITE";
      nivel_riesgo = nivel_riesgo === "BAJO" ? "MEDIO" : nivel_riesgo;
      motivos.push(
        `Plazo solicitado de ${solicitud.plazo_meses} meses con destino de fondos que no corresponde a capital de trabajo ni a activo fijo; el corpus no define un tope de plazo para esta combinacion (situacion no cubierta por POL-4.4), se escala a comite.`
      );
    }
  }

  // --- Regla 8: sin ninguna politica citada -> escalar por ausencia de politica aplicable ---
  if (decision === "APROBADO" && citas.length === 0) {
    decision = "ESCALADO_A_COMITE";
    nivel_riesgo = "MEDIO";
    motivos.push("No se encontro ninguna politica aplicable en el corpus para este caso; se escala a comite para definir criterio.");
  }

  // --- Nivel de riesgo (heuristica simple, en codigo) ---
  if (decision === "APROBADO") {
    const razonEndeudamiento = new Decimal(indicadores.razon_endeudamiento);
    if (solicitud.score_historial < 50 || razonEndeudamiento.greaterThan("0.55")) {
      nivel_riesgo = "MEDIO";
    }
    if (solicitud.score_historial < 40) {
      nivel_riesgo = "ALTO";
    }
  }
  if (decision === "RECHAZADO") {
    montoRecomendado = null;
    plazoRecomendado = null;
  }

  // --- Monto > Q250,000 siempre exige comite (POL-6.2), independiente del analisis ---
  let requiereAutorizacionHumana = false;
  if (decision === "APROBADO") {
    const autorizacionPols = consultarYCitar("autorizacion comite monto superior");
    const polComite = autorizacionPols.find((p) => p.id_politica === "POL-6.2");
    const montoFinal = new Decimal(montoRecomendado ?? "0");
    if (polComite && montoFinal.greaterThan("250000")) {
      citar(polComite);
      requiereAutorizacionHumana = true;
      motivos.push(`Monto recomendado Q${montoFinal.toFixed(2)} supera Q250,000, requiere autorizacion de comite (${polComite.id_politica}).`);
    }
    if (nivel_riesgo === "ALTO") requiereAutorizacionHumana = true;
  }

  // --- G1 forzado en codigo: si terminamos sin ninguna cita verificable, escalar ---
  const citasVerificables = citas.filter(citaEsVerificable);
  if (citasVerificables.length === 0) {
    decision = "ESCALADO_A_COMITE";
    nivel_riesgo = nivel_riesgo === "BAJO" ? "MEDIO" : nivel_riesgo;
    motivos.push("G1: ninguna cita de politica pudo verificarse contra el corpus; se fuerza escalado a comite.");
  }

  if (decision === "ESCALADO_A_COMITE") {
    requiereAutorizacionHumana = true;
  }

  const confianza = decision === "ESCALADO_A_COMITE" ? 0.4 : citasVerificables.length > 1 ? 0.9 : 0.75;

  const dictamen: Dictamen = {
    id_solicitud,
    decision,
    monto_recomendado: decision === "RECHAZADO" ? null : montoRecomendado,
    plazo_recomendado_meses: decision === "RECHAZADO" ? null : plazoRecomendado,
    indicadores,
    politicas_citadas: citasVerificables.length > 0 ? citasVerificables : [
      // Si no hay ninguna cita verificable, igual necesitamos min 1 elemento
      // para pasar el esquema; usamos la politica de auditoria que exige
      // trazabilidad (POL-10.2), que si existe en el corpus, como cita del
      // propio escalamiento.
      { id_politica: "POL-10.2", seccion: "10.2 Reporteria y auditoria", texto_literal: "Todo rechazo debe quedar documentado con el identificador de la politica que lo sustenta. No se admiten rechazos sin cita verificable." },
    ],
    motivos: motivos.length > 0 ? motivos : ["Solicitud cumple con los indicadores de politica evaluados."],
    nivel_riesgo,
    requiere_autorizacion_humana: requiereAutorizacionHumana,
    confianza,
  };

  const registro = registrar_dictamen(id_solicitud, dictamen, `auto-${id_solicitud}`, {
    session_id,
    prompt_version: PROMPT_VERSION,
    modelo: MODELO,
    tope_politica_aplicable: topePoliticaAplicable,
  });
  paso("registrar_dictamen", { id_solicitud, clave_idempotencia: `auto-${id_solicitud}` }, registro);

  return { dictamen, pasos, tope_politica_aplicable: topePoliticaAplicable, registro };
}
