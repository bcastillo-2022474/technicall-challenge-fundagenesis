import { err, ok, type Result } from "neverthrow";
import type Database from "better-sqlite3";
import type { CitaPolitica, DictamenPersistido, Indicadores } from "@origination/contract";
import type { Context } from "@server/kernel/context.js";
import { InfraError } from "@server/kernel/errors.js";

type DictamenConEmpresaRow = {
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
  nombre_empresa: string;
};

export function initListDictamenes(deps: { db: Database.Database }) {
  const stmt = deps.db.prepare(`
    SELECT d.*, s.nombre_empresa FROM dictamenes d
    JOIN solicitudes s ON s.id_solicitud = d.id_solicitud
    ORDER BY d.created_at DESC LIMIT 100
  `);

  return (_ctx: Context): Result<(DictamenPersistido & { nombre_empresa: string })[], InfraError> => {
    try {
      const rows = stmt.all() as DictamenConEmpresaRow[];
      return ok(
        rows.map((row) => ({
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
          nombre_empresa: row.nombre_empresa,
        }))
      );
    } catch (e) {
      return err(new InfraError("failed to list dictamenes", e as Error));
    }
  };
}

export type ListDictamenes = ReturnType<typeof initListDictamenes>;
