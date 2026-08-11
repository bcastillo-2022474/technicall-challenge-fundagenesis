import Decimal from "decimal.js";
import type { Indicadores, PoliticaCorpus, Solicitud, VeredictoRegla } from "@origination/contract";

// Generic interpreter for reglas[]/excepciones[] in policies.json -- no
// hardcoded branch per policy. NEVER decides the final decision: only
// computes one verdict per "deterministica" policy, injected into the LLM's
// context as already-resolved facts.

type Operator = "<=" | ">=" | "<" | ">" | "==" | "!=";

type Condition = {
  campo: string;
  operador: Operator;
  valor?: string | number | boolean;
  valor_campo?: string;
};

type Combinator = "AND" | "OR";

type RuleJson = {
  id: string;
  seccion: string;
  categoria: string;
  texto: string;
  severidad: string;
  tipo: "deterministica" | "semantica";
  aplica_si?: Condition[];
  regla?: { condiciones: Condition[]; combinador: Combinator };
};

type ExceptionJson = {
  id: string;
  seccion: string;
  categoria: string;
  texto: string;
  severidad: string;
  modifica: string;
  condiciones: Condition[];
  combinador: Combinator;
  nuevo_valor: { campo: string; valor: string | number | boolean }[];
};

export type RulesEngineResult = {
  veredictos: VeredictoRegla[];
  hechos: Record<string, string | number | boolean>;
};

function buildInitialFacts(solicitud: Solicitud, indicadores: Indicadores): Record<string, string | number | boolean> {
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
    monto_recomendado: solicitud.monto_solicitado,
  };
}

function toComparableValue(v: string | number | boolean): Decimal | string | boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return new Decimal(v);
  const isNumeric = /^-?\d+(\.\d+)?$/.test(v);
  return isNumeric ? new Decimal(v) : v;
}

function evaluateCondition(cond: Condition, hechos: Record<string, string | number | boolean>): boolean {
  const left = toComparableValue(hechos[cond.campo]!);
  const right = cond.valor_campo ? toComparableValue(hechos[cond.valor_campo]!) : toComparableValue(cond.valor!);

  if (left instanceof Decimal && right instanceof Decimal) {
    switch (cond.operador) {
      case "<=":
        return left.lessThanOrEqualTo(right);
      case ">=":
        return left.greaterThanOrEqualTo(right);
      case "<":
        return left.lessThan(right);
      case ">":
        return left.greaterThan(right);
      case "==":
        return left.equals(right);
      case "!=":
        return !left.equals(right);
    }
  }
  if (cond.operador === "==") return left === right;
  if (cond.operador === "!=") return left !== right;
  throw new Error(`operator ${cond.operador} not supported for non-numeric values (field=${cond.campo})`);
}

function evaluateConditions(condiciones: Condition[], combinador: Combinator, hechos: Record<string, string | number | boolean>): boolean {
  if (condiciones.length === 0) return true;
  const results = condiciones.map((c) => evaluateCondition(c, hechos));
  return combinador === "AND" ? results.every(Boolean) : results.some(Boolean);
}

function describeConditions(condiciones: Condition[]): string {
  return condiciones.map((c) => `${c.campo} ${c.operador} ${c.valor_campo ?? c.valor}`).join(" ");
}

function exceptionTope(exception: ExceptionJson): number | null {
  const nv = exception.nuevo_valor.find((v) => v.campo === "tope");
  return typeof nv?.valor === "number" ? nv.valor : null;
}

function isFullExemption(exception: ExceptionJson): boolean {
  return exception.nuevo_valor.some((v) => v.campo === "aplicable" && v.valor === false);
}

// When multiple exceptions apply to the same rule at once (e.g. POL-7.3 and
// POL-3.7 both modify POL-2.3 for a hipotecaria applicant with >60 months
// and score>=80), the corpus has no explicit precedence field, so the most
// favorable outcome to the applicant wins: a full exemption beats any
// numeric tope, and among topes the highest (most permissive, since these
// are all "<=" upper bounds) wins.
function findApplicableException(
  corpus: PoliticaCorpus,
  ruleId: string,
  hechos: Record<string, string | number | boolean>
): ExceptionJson | null {
  const applicable = (corpus.excepciones as ExceptionJson[]).filter(
    (e) => e.modifica === ruleId && evaluateConditions(e.condiciones, e.combinador, hechos)
  );
  if (applicable.length === 0) return null;
  if (applicable.length === 1) return applicable[0]!;

  const fullExemption = applicable.find(isFullExemption);
  if (fullExemption) return fullExemption;

  return applicable.reduce((most, current) => {
    const mostTope = exceptionTope(most);
    const currentTope = exceptionTope(current);
    if (currentTope === null) return most;
    if (mostTope === null) return current;
    return currentTope > mostTope ? current : most;
  });
}

function applyException(
  baseConditions: Condition[],
  exception: ExceptionJson
): { condiciones: Condition[]; applicable: boolean } {
  let applicable = true;
  const condiciones = baseConditions.map((c) => ({ ...c }));
  for (const nv of exception.nuevo_valor) {
    if (nv.campo === "aplicable") {
      applicable = Boolean(nv.valor);
    } else if (nv.campo === "tope" && condiciones[0]) {
      condiciones[0] = { ...condiciones[0], valor: nv.valor };
    }
  }
  return { condiciones, applicable };
}

// Rules are evaluated in policies.json order; amount-cap rules (POL-4.1,
// POL-3.1) must precede rules that read monto_recomendado (e.g. POL-6.2) --
// the corpus is already ordered this way, this function does not reorder.
export function evaluateRulesEngine(corpus: PoliticaCorpus, solicitud: Solicitud, indicadores: Indicadores): RulesEngineResult {
  const hechos = buildInitialFacts(solicitud, indicadores);
  const veredictos: VeredictoRegla[] = [];

  for (const rule of corpus.reglas as RuleJson[]) {
    if (rule.tipo !== "deterministica" || !rule.regla) continue;

    if (rule.aplica_si && !evaluateConditions(rule.aplica_si, "AND", hechos)) {
      veredictos.push({
        id_politica: rule.id,
        seccion: rule.seccion,
        texto_literal: rule.texto,
        cumple: true,
        aplicable: false,
        detalle: `no aplica a esta solicitud (condicion de aplicabilidad no se cumple: ${describeConditions(rule.aplica_si)})`,
      });
      continue;
    }

    const exception = findApplicableException(corpus, rule.id, hechos);
    const { condiciones, applicable } = exception
      ? applyException(rule.regla.condiciones, exception)
      : { condiciones: rule.regla.condiciones, applicable: true };

    if (!applicable) {
      veredictos.push({
        id_politica: exception!.id,
        seccion: exception!.seccion,
        texto_literal: exception!.texto,
        cumple: true,
        aplicable: true,
        detalle: `${rule.id} queda exceptuada por completo: ${describeConditions(exception!.condiciones)}`,
      });
      continue;
    }

    const cumple = evaluateConditions(condiciones, rule.regla.combinador, hechos);
    const citedPolicy = exception ?? rule;
    veredictos.push({
      id_politica: citedPolicy.id,
      seccion: citedPolicy.seccion,
      texto_literal: citedPolicy.texto,
      cumple,
      aplicable: true,
      detalle: `${describeConditions(condiciones)} -> ${cumple ? "cumple" : "no cumple"} (valores reales: ${condiciones.map((c) => `${c.campo}=${hechos[c.campo]}`).join(", ")})`,
    });

    // Side effect: if this rule caps monto_recomendado (POL-4.1, POL-3.1)
    // and was not met, the recommended amount drops to the applicable cap,
    // so later rules (POL-6.2) see it already updated.
    if (!cumple && condiciones[0]?.campo === "relacion_monto_ventas") {
      const sales = new Decimal(hechos.ventas_anuales as string);
      const capBySales = sales.times(condiciones[0].valor as number);
      const absoluteCap = new Decimal(500000);
      hechos.monto_recomendado = Decimal.min(capBySales, absoluteCap, new Decimal(hechos.monto_recomendado as string)).toFixed(2);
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
