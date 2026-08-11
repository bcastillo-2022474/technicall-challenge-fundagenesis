import Decimal from "decimal.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

/**
 * Converts an exact decimal amount (string, e.g. "12345.67") to cents
 * (INTEGER) for storage in SQLite -- necessary so that generated columns
 * (see db/schema.ts) perform exact INTEGER arithmetic without reintroducing
 * the binary floating-point error that decimal.js exists to avoid.
 */
export function toCents(decimalAmount: string): number {
  return new Decimal(decimalAmount).times(100).toDecimalPlaces(0).toNumber();
}

/** Inverse of toCents: cents (INTEGER) -> exact decimal string "0.00". */
export function fromCents(cents: number): string {
  return new Decimal(cents).dividedBy(100).toFixed(2);
}

/**
 * Converts a ratio scaled x10000 (INTEGER, see generated columns) to
 * the "0.XXXX" form that the contract requires (Indicators). Exact arithmetic:
 * both sides are integers, the only operation is formatting the decimal point.
 */
export function fromRatioX10000(valueX10000: number): string {
  return new Decimal(valueX10000).dividedBy(10000).toFixed(4);
}
