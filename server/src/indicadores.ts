import Decimal from "decimal.js";
import type { Indicadores, Solicitud } from "./types.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

/**
 * Calcula los 5 indicadores financieros exigidos por 5.3.1, siempre en
 * decimal.js exacto (nunca Number / punto flotante binario, nunca el LLM).
 *
 * Simplificacion documentada: la "cuota anual estimada del nuevo credito"
 * se aproxima como monto / (plazo_meses / 12), es decir amortizacion lineal
 * de capital sin interes compuesto. Una tabla de amortizacion real esta
 * fuera de alcance para este MVP (ver README).
 */
export function calcularIndicadores(s: Pick<Solicitud,
  "activos_totales" | "pasivos_totales" | "ventas_anuales" | "utilidad_neta" |
  "monto_solicitado" | "deuda_vigente_anual" | "plazo_meses" | "meses_operacion"
>): Indicadores {
  const activos = new Decimal(s.activos_totales);
  const pasivos = new Decimal(s.pasivos_totales);
  const ventas = new Decimal(s.ventas_anuales);
  const utilidad = new Decimal(s.utilidad_neta);
  const monto = new Decimal(s.monto_solicitado);
  const deudaVigente = new Decimal(s.deuda_vigente_anual);

  const razonEndeudamiento = activos.isZero() ? new Decimal(0) : pasivos.dividedBy(activos);
  const margenNeto = ventas.isZero() ? new Decimal(0) : utilidad.dividedBy(ventas);

  const plazoAnios = new Decimal(s.plazo_meses).dividedBy(12);
  const cuotaAnualEstimada = plazoAnios.isZero() ? monto : monto.dividedBy(plazoAnios);
  const denominadorCobertura = cuotaAnualEstimada.plus(deudaVigente);
  const coberturaServicioDeuda = denominadorCobertura.isZero()
    ? new Decimal(0)
    : utilidad.dividedBy(denominadorCobertura);

  const relacionMontoVentas = ventas.isZero() ? new Decimal(0) : monto.dividedBy(ventas);

  return {
    razon_endeudamiento: razonEndeudamiento.toFixed(4),
    margen_neto: margenNeto.toFixed(4),
    cobertura_servicio_deuda: coberturaServicioDeuda.toFixed(4),
    relacion_monto_ventas: relacionMontoVentas.toFixed(4),
    antiguedad_meses: s.meses_operacion,
  };
}
