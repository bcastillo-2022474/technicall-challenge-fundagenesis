import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { CitaPolitica, DictamenPersistido, Indicadores } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";

type DictamenRow = {
  id_dictamen: string;
  id_solicitud: string;
  decision: DictamenPersistido["decision"];
  estado: DictamenPersistido["estado"];
  monto_recomendado: string | null;
  plazo_recomendado_meses: number | null;
  indicadores_json: string;
  politicas_citadas_json: string;
  motivos_json: string;
  nivel_riesgo: DictamenPersistido["nivel_riesgo"];
  requiere_autorizacion_humana: number;
  confianza: number;
  modelo: string;
  created_at: string;
};

function rowToDictamenPersistido(row: DictamenRow): DictamenPersistido {
  return {
    id_solicitud: row.id_solicitud,
    id_dictamen: row.id_dictamen,
    decision: row.decision,
    estado: row.estado,
    monto_recomendado: row.monto_recomendado,
    plazo_recomendado_meses: row.plazo_recomendado_meses,
    indicadores: JSON.parse(row.indicadores_json) as Indicadores,
    politicas_citadas: JSON.parse(row.politicas_citadas_json) as CitaPolitica[],
    motivos: JSON.parse(row.motivos_json) as string[],
    nivel_riesgo: row.nivel_riesgo,
    requiere_autorizacion_humana: Boolean(row.requiere_autorizacion_humana),
    confianza: row.confianza,
    modelo: row.modelo,
    created_at: row.created_at,
  };
}

export function initGetDictamenesPorSolicitud(deps: { db: Database.Database }) {
  const stmt = deps.db.prepare("SELECT * FROM dictamenes WHERE id_solicitud = ? ORDER BY created_at ASC");

  return (_ctx: Context, id_solicitud: string): Result<DictamenPersistido[], InfraError> => {
    try {
      const rows = stmt.all(id_solicitud) as DictamenRow[];
      return ok(rows.map(rowToDictamenPersistido));
    } catch (e) {
      return err(new InfraError(`failed to list dictamenes for solicitud ${id_solicitud}`, e as Error));
    }
  };
}

export type GetDictamenesPorSolicitud = ReturnType<typeof initGetDictamenesPorSolicitud>;
