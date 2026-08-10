import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";
import { analizarYRegistrarSolicitud } from "./agente.js";

// ---------------------------------------------------------------------------
// Genera un historico de dictamenes (recomendado en 5.2.1) para poblar la
// vista de metricas, corriendo el agente REAL (Gemini) sobre un subconjunto
// pequeño de las solicitudes ya sembradas. Es un script separado de seed.ts
// a proposito: seed.ts debe poder correr sin GEMINI_API_KEY ni conexion a
// internet (es solo generacion de datos sinteticos), mientras que este
// script depende del LLM real y tarda varios segundos por solicitud.
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CANTIDAD = Number(process.argv[2] ?? 15);

const solicitudes = db
  .prepare("SELECT id_solicitud, nombre_empresa FROM solicitudes ORDER BY fecha_solicitud ASC LIMIT ?")
  .all(CANTIDAD) as { id_solicitud: string; nombre_empresa: string }[];

console.log(`Generando ${solicitudes.length} dictamenes historicos con el agente real...`);

let ok = 0;
for (const s of solicitudes) {
  try {
    const r = await analizarYRegistrarSolicitud(s.id_solicitud, "seed-historico", () => {});
    console.log(`  ${s.nombre_empresa} -> ${r.dictamen.decision} (${r.registro.estado})`);
    ok++;
  } catch (err) {
    console.log(`  ${s.nombre_empresa} -> ERROR: ${(err as Error).message}`);
  }
}

console.log(`\n${ok}/${solicitudes.length} dictamenes historicos generados.`);
