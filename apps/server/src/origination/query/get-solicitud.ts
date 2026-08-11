import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { Indicadores, Solicitud } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError, NotFoundError } from "@server/kernel/errors.js";
import { formatGeneratedIndicators } from "@server/origination/domain/calculate-indicators.js";
import { fromCents } from "@server/origination/domain/money.js";

type SolicitudRow = {
  id_solicitud: string;
  nombre_empresa: string;
  sector: Solicitud["sector"];
  meses_operacion: number;
  monto_solicitado_centavos: number;
  plazo_meses: number;
  destino_fondos: string;
  ventas_anuales_centavos: number;
  utilidad_neta_centavos: number;
  activos_totales_centavos: number;
  pasivos_totales_centavos: number;
  deuda_vigente_anual_centavos: number;
  score_historial: number;
  garantia_ofrecida: Solicitud["garantia_ofrecida"];
  fecha_solicitud: string;
  razon_endeudamiento_x10000: number;
  margen_neto_x10000: number;
  cobertura_servicio_deuda_x10000: number;
  relacion_monto_ventas_x10000: number;
};

function rowToSolicitud(row: SolicitudRow): Solicitud {
  return {
    id_solicitud: row.id_solicitud,
    nombre_empresa: row.nombre_empresa,
    sector: row.sector,
    meses_operacion: row.meses_operacion,
    monto_solicitado: fromCents(row.monto_solicitado_centavos),
    plazo_meses: row.plazo_meses,
    destino_fondos: row.destino_fondos,
    ventas_anuales: fromCents(row.ventas_anuales_centavos),
    utilidad_neta: fromCents(row.utilidad_neta_centavos),
    activos_totales: fromCents(row.activos_totales_centavos),
    pasivos_totales: fromCents(row.pasivos_totales_centavos),
    deuda_vigente_anual: fromCents(row.deuda_vigente_anual_centavos),
    score_historial: row.score_historial,
    garantia_ofrecida: row.garantia_ofrecida,
    fecha_solicitud: row.fecha_solicitud,
  };
}

function rowToIndicadores(row: SolicitudRow): Indicadores {
  return formatGeneratedIndicators(row);
}

export function initGetSolicitud(deps: { db: Database.Database }) {
  const stmt = deps.db.prepare("SELECT * FROM solicitudes WHERE id_solicitud = ?");

  return (_ctx: Context, id_solicitud: string): Result<{ solicitud: Solicitud; indicadores: Indicadores }, NotFoundError | InfraError> => {
    let row: SolicitudRow | undefined;
    try {
      row = stmt.get(id_solicitud) as SolicitudRow | undefined;
    } catch (e) {
      return err(new InfraError(`failed to read solicitud ${id_solicitud}`, e as Error));
    }
    if (!row) return err(new NotFoundError(`solicitud ${id_solicitud} not found`));
    return ok({ solicitud: rowToSolicitud(row), indicadores: rowToIndicadores(row) });
  };
}

export type GetSolicitud = ReturnType<typeof initGetSolicitud>;
