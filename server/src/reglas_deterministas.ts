import Decimal from "decimal.js";
import type { Indicadores, Solicitud } from "./types.js";
import { getPoliticaPorId } from "./politicas.js";

// ---------------------------------------------------------------------------
// Ver DECISIONES_AGENTE.md, Fase 3. La mayoria del corpus de politicas son
// comparaciones numericas contra un umbral fijo o pertenencia a un conjunto
// fijo (antiguedad minima, score minimo, topes de razon financiera, topes
// de monto, umbral de autorizacion de comite). Un LLM no aporta nada
// evaluando eso -- es exactamente el tipo de calculo que 5.3.1 ya exige
// precalcular en codigo para los indicadores financieros. Este modulo
// extiende ese mismo principio a las politicas de tipo umbral: las evalua
// en codigo, en decimal exacto, y devuelve un veredicto YA RESUELTO con la
// cita de politica ya adjunta. El LLM recibe estos veredictos como hechos,
// no los descubre llamando buscar_politica para cada uno.
//
// Lo que este modulo DELIBERADAMENTE NO resuelve (porque no es un problema
// de umbral, es un problema de juicio o de texto libre):
//   - Clasificar destino_fondos (texto libre) en una categoria regulada.
//   - Elegir entre dos excepciones que comparten tema pero tienen
//     condiciones distintas, cuando ambas podrian aplicar parcialmente.
//   - Redactar la justificacion en lenguaje natural para el analista.
// Esos casos siguen pasando por buscar_politica + el LLM.
// ---------------------------------------------------------------------------

export type VeredictoRegla = {
  id_politica: string;
  seccion: string;
  texto_literal: string;
  cumple: boolean;
  detalle: string;
};

export type ResultadoReglasDeterministas = {
  datos_financieros_consistentes: VeredictoRegla;
  elegibilidad_antiguedad: VeredictoRegla;
  score_historial: VeredictoRegla;
  sector_restringido: VeredictoRegla;
  razon_endeudamiento: VeredictoRegla;
  cobertura_servicio_deuda: VeredictoRegla;
  margen_neto: VeredictoRegla;
  relacion_monto_ventas: VeredictoRegla;
  tope_monto_por_ventas: VeredictoRegla;
  tope_monto_sin_garantia: VeredictoRegla | null;
  requiere_autorizacion_por_monto: VeredictoRegla;
  plazo_segun_destino: VeredictoPlazoDestino;
  // Valores numericos ya resueltos, para que resolucion_automatica.ts no
  // tenga que re-parsear los strings de "detalle" (esos son para
  // lectura humana / prompt del LLM, no para logica de codigo).
  montoMaximoRecomendable: string; // decimal como string, el menor de todos los topes aplicables
};

export type VeredictoPlazoDestino = {
  id_politica: string | null;
  seccion: string | null;
  texto_literal: string | null;
  cumple: boolean | null; // null = no se pudo determinar en codigo, requiere juicio del LLM
  detalle: string;
};

function cita(id: string) {
  const p = getPoliticaPorId(id);
  if (!p) throw new Error(`politica ${id} no encontrada en el corpus, revisar politicas.json`);
  return { id_politica: p.id, seccion: p.seccion, texto_literal: p.texto };
}

/**
 * Evalua en codigo cada politica de tipo umbral/pertenencia-a-conjunto
 * contra los datos de una solicitud y sus indicadores ya precalculados.
 * No decide el dictamen final: eso sigue siendo responsabilidad del LLM,
 * que combina estos veredictos con lo que si requiere juicio (excepciones
 * cruzadas, texto libre, redaccion).
 */
export function evaluarReglasDeterministas(
  solicitud: Solicitud,
  indicadores: Indicadores
): ResultadoReglasDeterministas {
  const razonEndeudamiento = new Decimal(indicadores.razon_endeudamiento);
  const coberturaServicioDeuda = new Decimal(indicadores.cobertura_servicio_deuda);
  const margenNeto = new Decimal(indicadores.margen_neto);
  const relacionMontoVentas = new Decimal(indicadores.relacion_monto_ventas);
  const monto = new Decimal(solicitud.monto_solicitado);
  const ventas = new Decimal(solicitud.ventas_anuales);
  const activos = new Decimal(solicitud.activos_totales);
  const pasivos = new Decimal(solicitud.pasivos_totales);
  const utilidad = new Decimal(solicitud.utilidad_neta);

  // Coherencia interna de los datos financieros declarados (POL-8.3). Esto
  // tambien es una comparacion pura -- pasivos > activos, o utilidad >
  // ventas -- asi que se evalua aqui en vez de dejar que el LLM tenga que
  // acordarse de buscarla. Si esto falla, el LLM debe escalar a comite
  // (ver prompt de sistema, regla 5): no hay excepcion posible.
  const datos_financieros_consistentes: VeredictoRegla = {
    ...cita("POL-8.3"),
    cumple: pasivos.lessThanOrEqualTo(activos) && utilidad.lessThanOrEqualTo(ventas),
    detalle: `pasivos_totales=Q${pasivos.toFixed(2)} vs activos_totales=Q${activos.toFixed(2)}; utilidad_neta=Q${utilidad.toFixed(2)} vs ventas_anuales=Q${ventas.toFixed(2)} (ambas inconsistencias invalidan el analisis automatizado, sin excepcion posible)`,
  };

  // Precedencia entre reglas de antiguedad: POL-1.8 es un veto absoluto
  // (< 6 meses, sin excepcion posible) que subsume a POL-1.2 (< 24 meses,
  // regla general) siempre que ambas apliquen -- cualquier solicitud con
  // menos de 6 meses tambien tiene menos de 24. Cuando ambas son ciertas,
  // se cita la mas especifica (POL-1.8), no la general, del mismo modo que
  // se elige la excepcion mas especifica para razon de endeudamiento mas
  // abajo. Citar solo la regla general en ese caso es una respuesta
  // correcta pero incompleta -- el motivo real y mas fuerte del rechazo es
  // el veto absoluto, no el minimo general.
  const elegibilidad_antiguedad: VeredictoRegla =
    solicitud.meses_operacion < 6
      ? {
          ...cita("POL-1.8"),
          cumple: false,
          detalle: `meses_operacion=${solicitud.meses_operacion} esta por debajo del veto absoluto de 6 meses (POL-1.8, sin excepcion aplicable) -- esta es la causa controlante del rechazo, mas especifica que el minimo general de POL-1.2`,
        }
      : {
          ...cita("POL-1.2"),
          cumple: solicitud.meses_operacion >= 24,
          detalle: `meses_operacion=${solicitud.meses_operacion} (minimo 24, salvo excepcion agropecuaria POL-1.5)`,
        };

  const score_historial: VeredictoRegla = {
    ...cita("POL-3.4"),
    cumple: solicitud.score_historial >= 60 || (solicitud.score_historial >= 40 && solicitud.garantia_ofrecida !== "ninguna"),
    detalle: `score_historial=${solicitud.score_historial}, garantia_ofrecida=${solicitud.garantia_ofrecida} (< 40 rechazo directo; 40-59 requiere garantia real)`,
  };

  // El enum sector (comercio, manufactura, servicios, agropecuario,
  // transporte, construccion, otros) no incluye ninguno de los sectores
  // restringidos que menciona POL-5.1/5.3 (juegos de azar, armamento,
  // sin licencia ambiental) como valor posible, asi que ese veto nunca se
  // dispara con los datos de esta prueba -- se deja documentado, no se
  // omite la politica. La unica restriccion de sector con datos reales que
  // la afecten es el requisito de score minimo para construccion (POL-5.3).
  const sector_restringido: VeredictoRegla = {
    ...cita("POL-5.3"),
    cumple: !(solicitud.sector === "construccion" && solicitud.score_historial < 55),
    detalle: `sector=${solicitud.sector}, score_historial=${solicitud.score_historial} (construccion requiere score >= 55; otros sectores restringidos del enum global no son representables en el modelo de datos actual)`,
  };

  // Topes de razon de endeudamiento: 0.65 general (POL-2.3), 0.85 con
  // hipoteca (POL-3.7), 0.75 con antiguedad>60m y score>=80 (POL-7.3).
  // Se evalua contra el tope MAS FAVORABLE que la solicitud pueda alcanzar,
  // pero se deja constancia de cual tope aplico en el detalle -- la
  // eleccion final de que excepcion citar la sigue haciendo el LLM,
  // este veredicto solo le ahorra tener que calcular el propio ratio.
  let topeEndeudamiento = new Decimal("0.65");
  let politicaEndeudamiento = "POL-2.3";
  if (solicitud.garantia_ofrecida === "hipotecaria") {
    topeEndeudamiento = new Decimal("0.85");
    politicaEndeudamiento = "POL-3.7";
  } else if (solicitud.meses_operacion > 60 && solicitud.score_historial >= 80) {
    topeEndeudamiento = new Decimal("0.75");
    politicaEndeudamiento = "POL-7.3";
  }
  const razon_endeudamiento: VeredictoRegla = {
    ...cita(politicaEndeudamiento),
    cumple: razonEndeudamiento.lessThanOrEqualTo(topeEndeudamiento),
    detalle: `razon_endeudamiento=${razonEndeudamiento.toFixed(4)}, tope_aplicable=${topeEndeudamiento.toFixed(2)} (segun garantia=${solicitud.garantia_ofrecida}, meses_operacion=${solicitud.meses_operacion}, score=${solicitud.score_historial})`,
  };

  const cobertura_servicio_deuda: VeredictoRegla = {
    ...cita("POL-2.7"),
    cumple: coberturaServicioDeuda.greaterThanOrEqualTo("1.25"),
    detalle: `cobertura_servicio_deuda=${coberturaServicioDeuda.toFixed(4)} (minimo 1.25)`,
  };

  const margen_neto: VeredictoRegla = {
    ...cita("POL-2.9"),
    cumple: margenNeto.greaterThanOrEqualTo(0),
    detalle: `margen_neto=${margenNeto.toFixed(4)} (no puede ser negativo)`,
  };

  const relacion_monto_ventas: VeredictoRegla = {
    ...cita("POL-2.5"),
    cumple: relacionMontoVentas.lessThanOrEqualTo("0.5"),
    detalle: `relacion_monto_ventas=${relacionMontoVentas.toFixed(4)} (tope absoluto 0.5, sin excepcion)`,
  };

  const topePorVentas = Decimal.min(ventas.times("0.30"), new Decimal("500000"));
  const exceptuaPorMontoBajo = monto.lessThan("20000");
  const tope_monto_por_ventas: VeredictoRegla = {
    ...cita(exceptuaPorMontoBajo ? "POL-4.6" : "POL-4.1"),
    cumple: exceptuaPorMontoBajo || monto.lessThanOrEqualTo(topePorVentas),
    detalle: `monto_solicitado=Q${monto.toFixed(2)}, tope_por_ventas=Q${topePorVentas.toFixed(2)} (30% de ventas, max Q500,000${exceptuaPorMontoBajo ? "; exceptuado por ser < Q20,000 (POL-4.6)" : ""})`,
  };

  let tope_monto_sin_garantia: VeredictoRegla | null = null;
  let topeSinGarantia: Decimal | null = null;
  if (solicitud.garantia_ofrecida === "ninguna") {
    const calificaExcepcion = solicitud.score_historial >= 85 && coberturaServicioDeuda.greaterThanOrEqualTo("2.0");
    topeSinGarantia = calificaExcepcion ? new Decimal("120000") : new Decimal("75000");
    tope_monto_sin_garantia = {
      ...cita(calificaExcepcion ? "POL-7.6" : "POL-3.1"),
      cumple: monto.lessThanOrEqualTo(topeSinGarantia),
      detalle: `garantia_ofrecida=ninguna, monto_solicitado=Q${monto.toFixed(2)}, tope=Q${topeSinGarantia.toFixed(2)}${calificaExcepcion ? " (excepcion POL-7.6 por score>=85 y cobertura>=2.0)" : ""}`,
    };
  }

  // El monto que realmente aplicaria tras todos los topes (usado solo para
  // decidir si el umbral de autorizacion de comite se dispara).
  const montoTrasTopes = Decimal.min(monto, topePorVentas, topeSinGarantia ?? monto);
  const requiere_autorizacion_por_monto: VeredictoRegla = {
    ...cita("POL-6.2"),
    cumple: true, // no es un "cumple/no cumple", es informativo: siempre se evalua
    detalle: montoTrasTopes.greaterThan("250000")
      ? `monto>Q250,000 (Q${montoTrasTopes.toFixed(2)}): requiere autorizacion de comite sin importar el resultado financiero`
      : `monto<=Q250,000 (Q${montoTrasTopes.toFixed(2)}): no dispara autorizacion obligatoria por monto`,
  };

  // POL-4.4 define plazo maximo por categoria: 36 meses para capital de
  // trabajo, 60 para activo fijo, 84 para la excepcion agropecuaria (POL-9.1).
  // Saber cual categoria aplica requiere interpretar destino_fondos (texto
  // libre), y eso es un problema de juicio, no de umbral -- el codigo NO
  // intenta adivinarlo con coincidencia de palabras clave. (Se probo un
  // clasificador por palabras clave en una version anterior de esta rama y
  // se descarto: un string-match decidiendo, sin supervision, si un credito
  // se aprueba es el mismo tipo de riesgo que dejarselo a un LLM sin
  // guardarrail -- mas barato, pero no mas confiable. Ver
  // FAST_PATH_EXPLORACION.md.)
  //
  // Lo unico que el codigo puede afirmar con certeza total, sin clasificar
  // nada, es: si el plazo solicitado ya esta dentro del tope MAS BAJO de
  // las tres categorias posibles (36 meses), es valido sin importar cual
  // categoria sea realmente -- no hace falta saber la categoria. Fuera de
  // eso, siempre se abstiene (cumple=null) y requiere al LLM interpretar
  // el texto real.
  const polPlazo = cita("POL-4.4");
  const plazo_segun_destino: VeredictoPlazoDestino =
    solicitud.plazo_meses <= 36
      ? {
          ...polPlazo,
          cumple: true,
          detalle: `plazo_meses=${solicitud.plazo_meses} esta dentro del tope mas bajo posible entre las categorias de POL-4.4 (36, capital de trabajo) -- valido sin necesidad de clasificar destino_fondos`,
        }
      : {
          id_politica: null,
          seccion: null,
          texto_literal: null,
          cumple: null,
          detalle: `plazo_meses=${solicitud.plazo_meses} excede el tope mas bajo posible (36); determinar si es valido requiere clasificar destino_fondos ("${solicitud.destino_fondos}") contra las categorias de POL-4.4, lo cual es un problema de interpretacion de texto libre, no resoluble en codigo`,
        };

  return {
    datos_financieros_consistentes,
    elegibilidad_antiguedad,
    score_historial,
    sector_restringido,
    razon_endeudamiento,
    cobertura_servicio_deuda,
    margen_neto,
    relacion_monto_ventas,
    tope_monto_por_ventas,
    tope_monto_sin_garantia,
    requiere_autorizacion_por_monto,
    plazo_segun_destino,
    montoMaximoRecomendable: montoTrasTopes.toFixed(2),
  };
}
