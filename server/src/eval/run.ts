import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "../db.js";
import { calcularIndicadores } from "../indicadores.js";
import { analizarYRegistrarSolicitud } from "../agente.js";
import { casos } from "./casos.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Script de evaluacion (5.3.6). Criterio de aprobacion por caso:
//   1. La `decision` debe coincidir EXACTAMENTE con la esperada.
//   2. Si el caso define `politica_esperada`, esa politica debe aparecer
//      entre las `politicas_citadas` del dictamen (coincidencia exacta de
//      id_politica, no basta con la categoria).
//   3. No se aplica tolerancia numerica: los indicadores son deterministas
//      (decimal.js), asi que un valor incorrecto es un bug, no un margen de
//      error aceptable.
// No se usa un LLM-as-judge aqui porque las 10 respuestas tienen una
// decision correcta objetiva (son casos de reglas, no de redaccion libre).
// ---------------------------------------------------------------------------

// inserta cada solicitud de los casos en una DB limpia para este run
db.exec("DELETE FROM eventos_observabilidad; DELETE FROM dictamenes; DELETE FROM solicitudes;");
const insertSolicitud = db.prepare(`
  INSERT INTO solicitudes (
    id_solicitud, nombre_empresa, sector, meses_operacion, monto_solicitado,
    plazo_meses, destino_fondos, ventas_anuales, utilidad_neta, activos_totales,
    pasivos_totales, deuda_vigente_anual, score_historial, garantia_ofrecida,
    fecha_solicitud, ind_razon_endeudamiento, ind_margen_neto, ind_cobertura_deuda,
    ind_relacion_monto_ventas, ind_antiguedad_meses
  ) VALUES (
    @id_solicitud, @nombre_empresa, @sector, @meses_operacion, @monto_solicitado,
    @plazo_meses, @destino_fondos, @ventas_anuales, @utilidad_neta, @activos_totales,
    @pasivos_totales, @deuda_vigente_anual, @score_historial, @garantia_ofrecida,
    @fecha_solicitud, @ind_razon_endeudamiento, @ind_margen_neto, @ind_cobertura_deuda,
    @ind_relacion_monto_ventas, @ind_antiguedad_meses
  )
`);

for (const caso of casos) {
  const ind = calcularIndicadores(caso.solicitud);
  insertSolicitud.run({
    ...caso.solicitud,
    ind_razon_endeudamiento: ind.razon_endeudamiento,
    ind_margen_neto: ind.margen_neto,
    ind_cobertura_deuda: ind.cobertura_servicio_deuda,
    ind_relacion_monto_ventas: ind.relacion_monto_ventas,
    ind_antiguedad_meses: ind.antiguedad_meses,
  });
}

let pasados = 0;
const filas: string[] = [];

for (const caso of casos) {
  const resultado = analizarYRegistrarSolicitud(caso.solicitud.id_solicitud, "eval-session", () => {});
  const decisionOk = resultado.dictamen.decision === caso.esperado.decision;
  const politicaOk =
    !caso.esperado.politica_esperada ||
    resultado.dictamen.politicas_citadas.some((c) => c.id_politica === caso.esperado.politica_esperada);
  const autorizacionOk =
    caso.esperado.requiere_autorizacion_humana === undefined ||
    resultado.dictamen.requiere_autorizacion_humana === caso.esperado.requiere_autorizacion_humana;

  const pasa = decisionOk && politicaOk && autorizacionOk;
  if (pasa) pasados++;

  filas.push(
    [
      pasa ? "PASA" : "FALLA",
      caso.categoria.padEnd(28),
      caso.nombre,
      `esperado=${caso.esperado.decision}`,
      `obtenido=${resultado.dictamen.decision}`,
      caso.esperado.politica_esperada ? `politica_esperada=${caso.esperado.politica_esperada}` : "",
      `citas=[${resultado.dictamen.politicas_citadas.map((c) => c.id_politica).join(",")}]`,
    ].join(" | ")
  );
}

const reporte = filas.join("\n") + `\n\n${pasados}/${casos.length} casos pasaron.\n`;
console.log(reporte);
fs.writeFileSync(path.join(__dirname, "resultados.txt"), reporte);

process.exit(pasados === casos.length ? 0 : 1);
