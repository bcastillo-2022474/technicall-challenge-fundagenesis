import Decimal from "decimal.js";
import type { Indicadores, Solicitud } from "@origination/contract";
import { fromRatioX10000 } from "./money.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

/**
 * Formats the 5 indicators already computed by SQLite's generated columns
 * (see db/schema.ts) into the "0.XXXX" string shape the contract requires.
 * This does NOT recompute anything from raw fields -- it only formats what
 * the database already derived. See calculateIndicatorsIndependently below
 * for the separate, from-scratch recomputation used by guardrail G2.
 */
export function formatGeneratedIndicators(row: {
  razon_endeudamiento_x10000: number;
  margen_neto_x10000: number;
  cobertura_servicio_deuda_x10000: number;
  relacion_monto_ventas_x10000: number;
  meses_operacion: number;
}): Indicadores {
  return {
    razon_endeudamiento: fromRatioX10000(row.razon_endeudamiento_x10000),
    margen_neto: fromRatioX10000(row.margen_neto_x10000),
    cobertura_servicio_deuda: fromRatioX10000(row.cobertura_servicio_deuda_x10000),
    relacion_monto_ventas: fromRatioX10000(row.relacion_monto_ventas_x10000),
    antiguedad_meses: row.meses_operacion,
  };
}

/**
 * Independent, from-scratch recomputation of the 5 indicators directly from
 * decimal.js -- deliberately NOT reading the generated columns. Used ONLY
 * by guardrail G2 (numeric coherence check): the whole point of G2 is to
 * verify the decision's indicators against a computation path that does not
 * share any code or state with what produced them, so a bug in the SQL
 * generated-column expressions would still be caught. Ported bit-for-bit
 * from the previous MVP's indicadores.ts (same precision, same rounding,
 * same zero-denominator guards) so this stays the trusted reference.
 *
 * Documented simplification: the "estimated annual payment for the new
 * credit" is approximated as amount / (term_months / 12), i.e. linear
 * capital amortization with no compound interest. A real amortization
 * table is out of scope for this project (see README).
 */
export function calculateIndicatorsIndependently(
  s: Pick<
    Solicitud,
    | "activos_totales"
    | "pasivos_totales"
    | "ventas_anuales"
    | "utilidad_neta"
    | "monto_solicitado"
    | "deuda_vigente_anual"
    | "plazo_meses"
    | "meses_operacion"
  >
): Indicadores {
  const assets = new Decimal(s.activos_totales);
  const liabilities = new Decimal(s.pasivos_totales);
  const sales = new Decimal(s.ventas_anuales);
  const profit = new Decimal(s.utilidad_neta);
  const amount = new Decimal(s.monto_solicitado);
  const existingDebt = new Decimal(s.deuda_vigente_anual);

  const debtRatio = assets.isZero() ? new Decimal(0) : liabilities.dividedBy(assets);
  const netMargin = sales.isZero() ? new Decimal(0) : profit.dividedBy(sales);

  const termYears = new Decimal(s.plazo_meses).dividedBy(12);
  const estimatedAnnualPayment = termYears.isZero() ? amount : amount.dividedBy(termYears);
  const coverageDenominator = estimatedAnnualPayment.plus(existingDebt);
  const debtServiceCoverage = coverageDenominator.isZero()
    ? new Decimal(0)
    : profit.dividedBy(coverageDenominator);

  const amountToSalesRatio = sales.isZero() ? new Decimal(0) : amount.dividedBy(sales);

  return {
    razon_endeudamiento: debtRatio.toFixed(4),
    margen_neto: netMargin.toFixed(4),
    cobertura_servicio_deuda: debtServiceCoverage.toFixed(4),
    relacion_monto_ventas: amountToSalesRatio.toFixed(4),
    antiguedad_meses: s.meses_operacion,
  };
}
