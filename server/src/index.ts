import express from "express";
import cors from "cors";
import { v4 as uuid } from "uuid";
import { db } from "./db.js";
import { analizarYRegistrarSolicitud, PROMPT_VERSION, MODELO } from "./agente.js";
import { evaluar_reglas_deterministas, calcular_indicadores, obtener_solicitud, registrar_dictamen, metricas_cartera } from "./tools.js";
import { resolverDeterministicamente } from "./resolucion_automatica.js";
import { registrarEvento, estimarTokensYCosto, obtenerEventosPorSesion } from "./observabilidad.js";

const MODELO_NINGUNO = "ninguno-regla-determinista";
const PROMPT_VERSION_DETERMINISTA = "v-fast-path-sin-llm";

// ---------------------------------------------------------------------------
// Servidor unico, sin capas extra: rutas expuestas directamente en app.ts
// para que el flujo (peticion -> agente -> herramientas -> respuesta SSE) se
// pueda seguir leyendo de arriba a abajo, sin saltar entre controladores.
// ---------------------------------------------------------------------------

const app = express();
app.use(cors());
app.use(express.json());

// -- listado simple de solicitudes, para que el frontend arme el chat -------
app.get("/api/solicitudes", (_req, res) => {
  const rows = db
    .prepare("SELECT id_solicitud, nombre_empresa, sector, monto_solicitado, fecha_solicitud FROM solicitudes ORDER BY fecha_solicitud DESC LIMIT 200")
    .all();
  res.json(rows);
});

app.get("/api/solicitudes/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM solicitudes WHERE id_solicitud = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "no encontrada" });
  res.json(row);
});

// ---------------------------------------------------------------------------
// Rama "fast-path" (ver DECISIONES_AGENTE.md): intenta resolver la
// solicitud SIN llamar al LLM en absoluto. Devuelve los veredictos
// deterministas siempre (para que el frontend anime el checklist) y, si
// resolverDeterministicamente tuvo exito, tambien el dictamen ya
// persistido. Si devuelve null, el frontend debe caer al flujo normal
// (POST /api/chat/analizar) porque el caso requiere juicio del LLM.
// ---------------------------------------------------------------------------
app.post("/api/solicitudes/:id/resolver", (req, res) => {
  const id_solicitud = req.params.id;
  const solicitud = obtener_solicitud(id_solicitud);
  const indicadores = calcular_indicadores(id_solicitud);
  if (!solicitud || !indicadores) return res.status(404).json({ error: "solicitud no encontrada" });

  const veredictos = evaluar_reglas_deterministas(id_solicitud)!;
  const dictamen = resolverDeterministicamente(solicitud, indicadores, veredictos);

  if (!dictamen) {
    return res.json({ resuelto: false, veredictos });
  }

  const registro = registrar_dictamen(id_solicitud, dictamen, `fastpath-${id_solicitud}`, {
    session_id: `fastpath-${uuid()}`,
    prompt_version: PROMPT_VERSION_DETERMINISTA,
    modelo: MODELO_NINGUNO,
    tope_politica_aplicable: veredictos.montoMaximoRecomendable,
  });

  res.json({ resuelto: true, veredictos, dictamen, registro });
});

// Escotilla manual: el analista pide analisis del agente sobre una
// solicitud que YA tiene un dictamen (resuelto por codigo o no). Nunca
// sobreescribe el dictamen existente -- crea uno nuevo con clave de
// idempotencia distinta, para comparacion lado a lado.
app.post("/api/solicitudes/:id/analizar-con-asistente", async (req, res) => {
  const id_solicitud = req.params.id;
  const session_id = uuid();
  try {
    const resultado = await analizarYRegistrarSolicitud(id_solicitud, session_id, () => {});
    res.json({ dictamen: resultado.dictamen, registro: resultado.registro, session_id });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// -- endpoint de chat con streaming (SSE) y cancelacion desde el cliente ----
// Se elige SSE (no WebSockets) porque el flujo es unidireccional
// servidor->cliente y HTTP/fetch+AbortController ya nos da cancelacion
// gratis; ver README/cuestionario 3.1 para la justificacion completa.
const streamsActivos = new Map<string, { cancelado: boolean }>();

app.post("/api/chat/analizar", async (req, res) => {
  const { id_solicitud } = req.body as { id_solicitud: string };
  const session_id = uuid();

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Session-Id", session_id);
  res.flushHeaders();

  const estadoStream = { cancelado: false };
  streamsActivos.set(session_id, estadoStream);

  function enviar(evento: string, data: unknown) {
    if (estadoStream.cancelado) return; // cliente cancelo: dejamos de emitir eventos restantes
    res.write(`event: ${evento}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  enviar("sesion", { session_id, prompt_version: PROMPT_VERSION, modelo: MODELO });

  let ultimoPaso = Date.now();
  try {
    const resultado = await analizarYRegistrarSolicitud(id_solicitud, session_id, (paso) => {
      const ahora = Date.now();
      const latenciaTranscurrida = ahora - ultimoPaso;
      ultimoPaso = ahora;

      // Los pasos marcados "precalculado, inyectado en contexto" (ver
      // agente.ts) son llamadas a funciones locales, NO al proveedor de
      // LLM -- no cuestan tokens, costo, ni latencia de red real. Sin este
      // chequeo, estimarTokensYCosto fabricaria un costo falso basado
      // solo en el tamaño del JSON, aunque no se hizo ninguna llamada.
      const esLlamadaRealAlProveedor = !paso.herramienta.includes("(precalculado");
      const { tokens_entrada, tokens_salida, costo_estimado_usd } = esLlamadaRealAlProveedor
        ? estimarTokensYCosto(paso.argumentos, paso.resultado)
        : { tokens_entrada: 0, tokens_salida: 0, costo_estimado_usd: 0 };
      const latencia_ms = esLlamadaRealAlProveedor ? latenciaTranscurrida : 0;

      registrarEvento({
        session_id,
        id_solicitud,
        prompt_version: PROMPT_VERSION,
        modelo: MODELO,
        herramienta: paso.herramienta,
        argumentos: paso.argumentos,
        resultado: paso.resultado,
        tokens_entrada,
        tokens_salida,
        latencia_ms,
        costo_estimado_usd,
      });
      enviar("paso_herramienta", { ...paso, tokens_entrada, tokens_salida, latencia_ms, costo_estimado_usd });
    });

    enviar("dictamen_final", resultado.dictamen);
    enviar("fin", { estado: resultado.registro.estado, id_dictamen: resultado.registro.id_dictamen });
  } catch (err) {
    enviar("error", { mensaje: (err as Error).message });
  } finally {
    streamsActivos.delete(session_id);
    res.end();
  }
});

// El cliente llama esto (p.ej. al hacer click en "cancelar" o al abortar el
// fetch) para marcar el stream como cancelado. Como el motor de reglas
// corre sincrono en este MVP, la cancelacion detiene la EMISION de eventos
// restantes; con un LLM real, este mismo flag se consultaria entre chunks
// del streaming del proveedor para cortar la generacion a mitad de camino.
app.post("/api/chat/cancelar/:session_id", (req, res) => {
  const estado = streamsActivos.get(req.params.session_id);
  if (estado) estado.cancelado = true;
  res.json({ ok: true });
});

// Todos los dictamenes de una solicitud, mas antiguo primero. Con el
// fast-path puede haber mas de uno por solicitud (el resuelto en codigo, y
// opcionalmente uno del agente pedido manualmente) -- el campo `modelo` de
// cada fila distingue cual es cual para el frontend y para auditoria.
app.get("/api/solicitudes/:id/dictamenes", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM dictamenes WHERE id_solicitud = ? ORDER BY created_at ASC")
    .all(req.params.id);
  res.json(rows);
});

// -- confirmacion explicita del analista (guardarrail G4) -------------------
app.post("/api/dictamenes/:id/confirmar", (req, res) => {
  const dictamen = db.prepare("SELECT * FROM dictamenes WHERE id_dictamen = ?").get(req.params.id) as
    | { estado: string }
    | undefined;
  if (!dictamen) return res.status(404).json({ error: "dictamen no encontrado" });
  if (dictamen.estado !== "PENDIENTE_AUTORIZACION") {
    return res.status(400).json({ error: `el dictamen esta en estado '${dictamen.estado}', no requiere confirmacion` });
  }
  db.prepare("UPDATE dictamenes SET estado = 'EN_FIRME', confirmed_at = ? WHERE id_dictamen = ?").run(
    new Date().toISOString(),
    req.params.id
  );
  res.json({ ok: true, estado: "EN_FIRME" });
});

app.get("/api/dictamenes", (_req, res) => {
  const rows = db
    .prepare(
      `SELECT d.*, s.nombre_empresa FROM dictamenes d
       JOIN solicitudes s ON s.id_solicitud = d.id_solicitud
       ORDER BY d.created_at DESC LIMIT 100`
    )
    .all();
  res.json(rows);
});

app.get("/api/dictamenes/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM dictamenes WHERE id_dictamen = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "no encontrado" });
  res.json(row);
});

// -- metricas de cartera ------------------------------------------------
app.get("/api/metricas", (_req, res) => {
  res.json(metricas_cartera({}));
});

// -- observabilidad: eventos de una sesion --------------------------------
app.get("/api/observabilidad/:session_id", (req, res) => {
  res.json(obtenerEventosPorSesion(req.params.session_id));
});

const PORT = 4000;
app.listen(PORT, () => {
  console.log(`API escuchando en http://localhost:${PORT}`);
});
