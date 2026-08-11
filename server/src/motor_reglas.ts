import Decimal from "decimal.js";
import type { Indicadores, Solicitud } from "./types.js";
import { corpus } from "./politicas.js";

// ---------------------------------------------------------------------------
// Motor de reglas GENERICO: interpreta las reglas y excepciones tal como
// estan definidas en politicas.json (condiciones/combinador/aplica_si en
// reglas[], condiciones/modifica/nuevo_valor en excepciones[]) en vez de
// tener una rama de codigo hardcodeada por politica. Agregar o cambiar una
// politica de tipo "deterministica" en el corpus JSON no requiere tocar
// este archivo.
//
// IMPORTANTE (ver EVOLUCION_ARQUITECTURA.md): este motor NUNCA decide el
// dictamen final. Solo calcula, en decimal exacto, un veredicto por cada
// politica de tipo "deterministica" -- esos veredictos se inyectan en el
// contexto del LLM como hechos ya resueltos. El LLM sigue siendo quien
// decide, y el analista sigue confirmando cada solicitud, sin excepcion.
// Este motor reemplaza "el LLM descubre el umbral llamando herramientas" por
// "el codigo ya se lo entrega calculado", nunca reemplaza al LLM ni al
// analista en la decision misma.
// ---------------------------------------------------------------------------

type Operador = "<=" | ">=" | "<" | ">" | "==" | "!=";

type Condicion = {
  campo: string;
  operador: Operador;
  valor?: string | number | boolean;
  valor_campo?: string; // compara contra otro campo de "hechos", no un literal
};

type Combinador = "AND" | "OR";

type ReglaJson = {
  id: string;
  seccion: string;
  categoria: string;
  texto: string;
  severidad: string;
  tipo: "deterministica" | "semantica";
  aplica_si?: Condicion[];
  regla?: { condiciones: Condicion[]; combinador: Combinador };
};

type ExcepcionJson = {
  id: string;
  seccion: string;
  categoria: string;
  texto: string;
  severidad: string;
  modifica: string;
  condiciones: Condicion[];
  combinador: Combinador;
  nuevo_valor: { campo: string; valor: string | number | boolean }[];
};

export type VeredictoRegla = {
  id_politica: string;
  seccion: string;
  texto_literal: string;
  cumple: boolean;
  aplicable: boolean; // false si aplica_si no se cumplio: la regla se omitio, no fallo
  detalle: string;
};

export type ResultadoMotor = {
  veredictos: VeredictoRegla[];
  // Hechos derivados durante la evaluacion (ej. monto_recomendado tras
  // aplicar topes), disponibles para reglas posteriores que dependan de
  // ellos y para inyectar en el contexto del LLM junto a los veredictos.
  hechos: Record<string, string | number | boolean>;
};

/**
 * "Hechos" = todos los valores contra los que se pueden escribir
 * condiciones: los campos crudos de la solicitud, los indicadores
 * precalculados, y cualquier valor derivado que el propio motor calcule
 * sobre la marcha (ej. monto_recomendado).
 */
function construirHechosIniciales(solicitud: Solicitud, indicadores: Indicadores): Record<string, string | number | boolean> {
  return {
    meses_operacion: solicitud.meses_operacion,
    monto_solicitado: solicitud.monto_solicitado,
    plazo_meses: solicitud.plazo_meses,
    ventas_anuales: solicitud.ventas_anuales,
    utilidad_neta: solicitud.utilidad_neta,
    activos_totales: solicitud.activos_totales,
    pasivos_totales: solicitud.pasivos_totales,
    deuda_vigente_anual: solicitud.deuda_vigente_anual,
    score_historial: solicitud.score_historial,
    garantia_ofrecida: solicitud.garantia_ofrecida,
    sector: solicitud.sector,
    razon_endeudamiento: indicadores.razon_endeudamiento,
    margen_neto: indicadores.margen_neto,
    cobertura_servicio_deuda: indicadores.cobertura_servicio_deuda,
    relacion_monto_ventas: indicadores.relacion_monto_ventas,
    antiguedad_meses: indicadores.antiguedad_meses,
    // Antes de que cualquier regla de tope de monto corra, el "monto
    // recomendado" de partida es simplemente el monto solicitado -- las
    // reglas de tope (POL-4.1, POL-3.1) lo van reduciendo si corresponde.
    monto_recomendado: solicitud.monto_solicitado,
  };
}

function aValorComparable(v: string | number | boolean): Decimal | string | boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return new Decimal(v);
  // strings numericos (decimales guardados como string) se comparan como
  // Decimal; strings no numericos (sector, garantia_ofrecida) se comparan
  // como texto.
  const esNumerico = /^-?\d+(\.\d+)?$/.test(v);
  return esNumerico ? new Decimal(v) : v;
}

function evaluarCondicion(cond: Condicion, hechos: Record<string, string | number | boolean>): boolean {
  const izquierda = aValorComparable(hechos[cond.campo]);
  const derecha = cond.valor_campo
    ? aValorComparable(hechos[cond.valor_campo])
    : aValorComparable(cond.valor!);

  if (izquierda instanceof Decimal && derecha instanceof Decimal) {
    switch (cond.operador) {
      case "<=": return izquierda.lessThanOrEqualTo(derecha);
      case ">=": return izquierda.greaterThanOrEqualTo(derecha);
      case "<": return izquierda.lessThan(derecha);
      case ">": return izquierda.greaterThan(derecha);
      case "==": return izquierda.equals(derecha);
      case "!=": return !izquierda.equals(derecha);
    }
  }
  // comparacion de texto/booleano: solo == y != tienen sentido
  if (cond.operador === "==") return izquierda === derecha;
  if (cond.operador === "!=") return izquierda !== derecha;
  throw new Error(`operador ${cond.operador} no soportado para valores no numericos (campo=${cond.campo})`);
}

function evaluarCondiciones(condiciones: Condicion[], combinador: Combinador, hechos: Record<string, string | number | boolean>): boolean {
  if (condiciones.length === 0) return true;
  const resultados = condiciones.map((c) => evaluarCondicion(c, hechos));
  return combinador === "AND" ? resultados.every(Boolean) : resultados.some(Boolean);
}

function describirCondiciones(condiciones: Condicion[]): string {
  return condiciones
    .map((c) => `${c.campo} ${c.operador} ${c.valor_campo ?? c.valor}`)
    .join(" ");
}

/**
 * Busca, entre las excepciones que modifican `reglaId`, la que aplique a
 * estos hechos. Si mas de una aplica (no ocurre en el corpus actual, pero
 * el motor no lo asume), se toma la primera declarada -- el orden en el
 * JSON actua como prioridad implicita, de mas especifica a menos.
 */
function excepcionAplicable(reglaId: string, hechos: Record<string, string | number | boolean>): ExcepcionJson | null {
  const candidatas = (corpus.excepciones as ExcepcionJson[]).filter((e) => e.modifica === reglaId);
  for (const exc of candidatas) {
    if (evaluarCondiciones(exc.condiciones, exc.combinador, hechos)) return exc;
  }
  return null;
}

/** Aplica los nuevo_valor de una excepcion sobre una copia de la condicion base a evaluar. */
function aplicarExcepcion(condicionesBase: Condicion[], excepcion: ExcepcionJson): { condiciones: Condicion[]; aplicable: boolean } {
  let aplicable = true;
  const condiciones = condicionesBase.map((c) => ({ ...c }));
  for (const nv of excepcion.nuevo_valor) {
    if (nv.campo === "aplicable") {
      aplicable = Boolean(nv.valor);
    } else if (nv.campo === "tope") {
      // sustituye el valor literal de la (unica) condicion base por el
      // nuevo tope que otorga la excepcion.
      if (condiciones[0]) condiciones[0] = { ...condiciones[0], valor: nv.valor };
    }
  }
  return { condiciones, aplicable };
}

/**
 * Evalua todas las reglas deterministicas del corpus contra los hechos de
 * una solicitud, en el orden en que aparecen en politicas.json. Las
 * reglas de monto (que producen monto_recomendado) deben ir antes que
 * cualquier regla que dependa de monto_recomendado (ej. POL-6.2) --
 * politicas.json ya esta ordenado asi; el motor no reordena por si solo.
 */
export function evaluarMotorReglas(solicitud: Solicitud, indicadores: Indicadores): ResultadoMotor {
  const hechos = construirHechosIniciales(solicitud, indicadores);
  const veredictos: VeredictoRegla[] = [];

  for (const regla of corpus.reglas as ReglaJson[]) {
    if (regla.tipo !== "deterministica" || !regla.regla) continue;

    if (regla.aplica_si && !evaluarCondiciones(regla.aplica_si, "AND", hechos)) {
      veredictos.push({
        id_politica: regla.id,
        seccion: regla.seccion,
        texto_literal: regla.texto,
        cumple: true,
        aplicable: false,
        detalle: `no aplica a esta solicitud (condicion de aplicabilidad no se cumple: ${describirCondiciones(regla.aplica_si)})`,
      });
      continue;
    }

    const excepcion = excepcionAplicable(regla.id, hechos);
    const { condiciones, aplicable } = excepcion
      ? aplicarExcepcion(regla.regla.condiciones, excepcion)
      : { condiciones: regla.regla.condiciones, aplicable: true };

    if (!aplicable) {
      veredictos.push({
        id_politica: excepcion!.id,
        seccion: excepcion!.seccion,
        texto_literal: excepcion!.texto,
        cumple: true,
        aplicable: true,
        detalle: `${regla.id} queda exceptuada por completo: ${describirCondiciones(excepcion!.condiciones)}`,
      });
      continue;
    }

    const cumple = evaluarCondiciones(condiciones, regla.regla.combinador, hechos);
    const politicaCitada = excepcion ?? regla;
    veredictos.push({
      id_politica: politicaCitada.id,
      seccion: politicaCitada.seccion,
      texto_literal: politicaCitada.texto,
      cumple,
      aplicable: true,
      detalle: `${describirCondiciones(condiciones)} -> ${cumple ? "cumple" : "no cumple"} (valores reales: ${condiciones.map((c) => `${c.campo}=${hechos[c.campo]}`).join(", ")})`,
    });

    // Efecto lateral: si esta regla limita monto_recomendado (POL-4.1,
    // POL-3.1) y no se cumplio, el monto recomendado baja al tope
    // aplicable, para que reglas posteriores (POL-6.2) lo vean actualizado.
    if (!cumple && condiciones[0]?.campo === "relacion_monto_ventas") {
      const ventas = new Decimal(hechos.ventas_anuales as string);
      const topePorVentas = ventas.times(condiciones[0].valor as number);
      const topeAbsoluto = new Decimal(500000);
      hechos.monto_recomendado = Decimal.min(topePorVentas, topeAbsoluto, new Decimal(hechos.monto_recomendado as string)).toFixed(2);
    }
    if (!cumple && condiciones[0]?.campo === "monto_solicitado") {
      hechos.monto_recomendado = Decimal.min(
        new Decimal(condiciones[0].valor as number),
        new Decimal(hechos.monto_recomendado as string)
      ).toFixed(2);
    }
  }

  return { veredictos, hechos };
}
