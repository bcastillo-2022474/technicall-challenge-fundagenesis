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

function esperar(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * El nivel gratuito de Gemini limita requests por minuto (medido en vivo:
 * 15 RPM para gemini-flash-lite-latest en esta cuenta, con un cupo aparte
 * para el modelo de embeddings). Cada caso hace varias llamadas (una por
 * herramienta, mas una llamada de embedding por busqueda de politica), asi
 * que un lote de 10 casos seguidos puede agotar el cupo mas de una vez.
 * Ademas del 429 por cuota (con retryDelay explicito), el servicio a veces
 * devuelve 503 "UNAVAILABLE" por alta demanda transitoria del lado de
 * Google, sin retryDelay. En vez de fallar el caso, reintentamos ambos
 * tipos de error hasta 3 veces por caso.
 */
async function analizarConReintento(idSolicitud: string, intentosRestantes = 3): Promise<Awaited<ReturnType<typeof analizarYRegistrarSolicitud>>> {
  try {
    return await analizarYRegistrarSolicitud(idSolicitud, "eval-session", () => {});
  } catch (err) {
    const mensaje = (err as Error).message;
    const esRateLimit = mensaje.match(/"retryDelay":"(\d+)s"/);
    const esTransitorio =
      mensaje.includes("UNAVAILABLE") || mensaje.includes("high demand") || mensaje.includes('"code":500');
    if (intentosRestantes > 0 && (esRateLimit || esTransitorio)) {
      const esperaMs = esRateLimit ? (Number(esRateLimit[1]) + 1) * 1000 : 10_000;
      console.log(`  (${esRateLimit ? "limite de tasa" : "error transitorio del proveedor"}, esperando ${esperaMs / 1000}s antes de reintentar...)`);
      await esperar(esperaMs);
      return analizarConReintento(idSolicitud, intentosRestantes - 1);
    }
    throw err;
  }
}

let pasados = 0;
const filas: string[] = [];

// Secuencial (no Promise.all): el agente ahora llama a un LLM real
// (Gemini) por caso, y correr todo en paralelo arriesga el limite de
// tasa del nivel gratuito.
for (const caso of casos) {
  let resultado;
  try {
    resultado = await analizarConReintento(caso.solicitud.id_solicitud);
  } catch (err) {
    filas.push(`FALLA | ${caso.categoria.padEnd(28)} | ${caso.nombre} | ERROR: ${(err as Error).message}`);
    continue;
  }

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
