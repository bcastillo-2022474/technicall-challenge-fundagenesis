import { useEffect, useRef, useState } from "react";
import type {
  Dictamen,
  DictamenPersistido,
  Metricas,
  PasoHerramienta,
  ResultadoMotor,
  Solicitud,
} from "./types";

const API = "http://localhost:4000";

// ---------------------------------------------------------------------------
// Toda la app vive en este archivo a proposito: es un MVP para entender el
// flujo (peticion -> stream de herramientas -> dictamen -> confirmacion),
// no una app mantenible a largo plazo. Preferimos leer todo de arriba a
// abajo sobre navegar entre 10 componentes pequeños.
// ---------------------------------------------------------------------------

export default function App() {
  const [vista, setVista] = useState<"chat" | "metricas">("chat");

  return (
    <div className="app">
      <header className="app-header">
        <h1>Asistente de originacion crediticia PyME</h1>
        <nav>
          <button className={vista === "chat" ? "activo" : ""} onClick={() => setVista("chat")}>
            Analisis
          </button>
          <button className={vista === "metricas" ? "activo" : ""} onClick={() => setVista("metricas")}>
            Metricas de cartera
          </button>
        </nav>
      </header>
      {vista === "chat" ? <VistaAnalisis /> : <VistaMetricas />}
    </div>
  );
}

// =============================================================================
// Vista de analisis. Una sola ruta: TODA solicitud pasa por el agente LLM y
// el analista humano, siempre -- no hay bucket de auto-resolucion (ver
// EVOLUCION_ARQUITECTURA.md). Lo que antes era un "fast-path" en codigo
// ahora es un veredicto por politica, precalculado por el motor de reglas
// generico (motor_reglas.ts) e inyectado como contexto estable en el primer
// mensaje del agente -- el frontend lo muestra apenas llega como parte del
// feed de streaming, no como una ruta separada.
//
// El analista puede pedir un segundo analisis del agente sobre el mismo
// caso -- eso NUNCA sobreescribe el dictamen existente, crea uno nuevo para
// comparar lado a lado.
// =============================================================================
function VistaAnalisis() {
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [seleccionada, setSeleccionada] = useState<Solicitud | null>(null);
  const [detalleSolicitud, setDetalleSolicitud] = useState<Record<string, unknown> | null>(null);
  const [pasos, setPasos] = useState<PasoHerramienta[]>([]);
  const [veredictos, setVeredictos] = useState<ResultadoMotor | null>(null);
  const [dictamen, setDictamen] = useState<Dictamen | null>(null);
  const [idDictamen, setIdDictamen] = useState<string | null>(null);
  const [estadoDictamen, setEstadoDictamen] = useState<string | null>(null);
  const [analizando, setAnalizando] = useState(false);
  const [dictamenesSolicitud, setDictamenesSolicitud] = useState<DictamenPersistido[]>([]);
  const [pidiendoSegundoAnalisis, setPidiendoSegundoAnalisis] = useState(false);
  const [errorSegundoAnalisis, setErrorSegundoAnalisis] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Referencia siempre actualizada al id de la solicitud seleccionada
  // ahora mismo. Necesaria porque dentro de una funcion async, el valor de
  // `seleccionada` (estado de React) queda "congelado" al momento en que
  // esa funcion se creo -- no se puede usar `seleccionada` para detectar
  // si el usuario cambio de solicitud MIENTRAS la peticion estaba en
  // curso. Un ref si se lee en su valor mas reciente en cualquier momento.
  const seleccionadaIdRef = useRef<string | null>(null);

  useEffect(() => {
    fetch(`${API}/api/solicitudes`)
      .then((r) => r.json())
      .then(setSolicitudes);
  }, []);

  function limpiarEstadoAnalisis() {
    setPasos([]);
    setVeredictos(null);
    setDictamen(null);
    setIdDictamen(null);
    setEstadoDictamen(null);
    setDictamenesSolicitud([]);
    setErrorSegundoAnalisis(null);
  }

  async function seleccionarSolicitud(s: Solicitud) {
    seleccionadaIdRef.current = s.id_solicitud;
    setSeleccionada(s);
    limpiarEstadoAnalisis();
    const detalle = await fetch(`${API}/api/solicitudes/${s.id_solicitud}`).then((r) => r.json());
    setDetalleSolicitud(detalle);
  }

  async function cargarDictamenesSolicitud(idSolicitud: string) {
    const rows: DictamenPersistido[] = await fetch(`${API}/api/solicitudes/${idSolicitud}/dictamenes`).then((r) =>
      r.json()
    );
    setDictamenesSolicitud(rows);
  }

  async function analizar() {
    if (!seleccionada) return;
    const idSolicitudDeEstaLlamada = seleccionada.id_solicitud;
    limpiarEstadoAnalisis();
    setAnalizando(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await fetch(`${API}/api/chat/analizar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id_solicitud: idSolicitudDeEstaLlamada }),
        signal: controller.signal,
      });
      sessionIdRef.current = resp.headers.get("X-Session-Id");

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const bloques = buffer.split("\n\n");
        buffer = bloques.pop() ?? "";
        for (const bloque of bloques) {
          const lineaEvento = bloque.split("\n").find((l) => l.startsWith("event: "));
          const lineaData = bloque.split("\n").find((l) => l.startsWith("data: "));
          if (!lineaEvento || !lineaData) continue;
          const evento = lineaEvento.replace("event: ", "");
          const data = JSON.parse(lineaData.replace("data: ", ""));

          // Si el analista ya selecciono otra solicitud mientras este
          // stream estaba en curso, estos eventos quedaron obsoletos -- no
          // pisar el estado de lo que se ve en pantalla ahora. Se compara
          // contra el ref (siempre actualizado), NO contra `seleccionada`.
          if (seleccionadaIdRef.current !== idSolicitudDeEstaLlamada) continue;

          if (evento === "paso_herramienta") {
            setPasos((prev) => [...prev, data]);
            // El veredicto del motor de reglas llega como un paso mas del
            // feed (precalculado, inyectado en contexto) -- se extrae aca
            // para poder renderizarlo con su propio panel, ademas de
            // quedar visible en el feed general de actividad.
            if (String(data.herramienta).startsWith("evaluar_reglas_deterministas")) {
              setVeredictos(data.resultado as ResultadoMotor);
            }
          }
          if (evento === "dictamen_final") setDictamen(data);
          if (evento === "fin") {
            setIdDictamen(data.id_dictamen);
            setEstadoDictamen(data.estado);
            cargarDictamenesSolicitud(idSolicitudDeEstaLlamada);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") console.error(err);
    } finally {
      if (seleccionadaIdRef.current === idSolicitudDeEstaLlamada) setAnalizando(false);
    }
  }

  async function pedirSegundoAnalisis() {
    if (!seleccionada) return;
    const idSolicitudDeEstaLlamada = seleccionada.id_solicitud;
    setPidiendoSegundoAnalisis(true);
    setErrorSegundoAnalisis(null);
    try {
      const resp = await fetch(`${API}/api/solicitudes/${idSolicitudDeEstaLlamada}/analizar`, {
        method: "POST",
      });
      const r = await resp.json();

      // Si el analista selecciono otra solicitud mientras esta peticion
      // estaba en curso, esta respuesta (exitosa o de error) ya no
      // corresponde a lo que se ve en pantalla -- se descarta por
      // completo en vez de pisar el estado de la solicitud actualmente
      // seleccionada. Se compara contra el ref, no contra `seleccionada`
      // (congelado al valor de cuando se creo esta funcion).
      if (seleccionadaIdRef.current !== idSolicitudDeEstaLlamada) return;

      if (!resp.ok || !r.dictamen) {
        setErrorSegundoAnalisis(r.error ?? `El asistente no pudo completar el analisis (HTTP ${resp.status}).`);
        return;
      }
      await cargarDictamenesSolicitud(idSolicitudDeEstaLlamada);
    } catch (err) {
      setErrorSegundoAnalisis(`No se pudo contactar al servidor: ${(err as Error).message}`);
    } finally {
      setPidiendoSegundoAnalisis(false);
    }
  }

  function cancelar() {
    abortRef.current?.abort();
    if (sessionIdRef.current) {
      fetch(`${API}/api/chat/cancelar/${sessionIdRef.current}`, { method: "POST" });
    }
    setAnalizando(false);
  }

  async function confirmar() {
    if (!idDictamen) return;
    const r = await fetch(`${API}/api/dictamenes/${idDictamen}/confirmar`, { method: "POST" }).then((r) => r.json());
    if (r.ok) setEstadoDictamen(r.estado);
  }

  return (
    <div className="vista-analisis">
      <aside className="lista-solicitudes">
        <h2>Solicitudes</h2>
        <ul>
          {solicitudes.map((s) => (
            <li
              key={s.id_solicitud}
              className={seleccionada?.id_solicitud === s.id_solicitud ? "activo" : ""}
              onClick={() => seleccionarSolicitud(s)}
            >
              <strong>{s.nombre_empresa}</strong>
              <span>
                {s.sector} · Q{s.monto_solicitado}
              </span>
            </li>
          ))}
        </ul>
      </aside>

      <main className="panel-chat">
        {!seleccionada ? (
          <p className="vacio">Selecciona una solicitud para analizar.</p>
        ) : (
          <>
            <div className="solicitud-detalle">
              <h2>{seleccionada.nombre_empresa}</h2>
              {detalleSolicitud && (
                <p className="destino-fondos">
                  <em>Destino de fondos declarado (entrada no confiable, ver G5):</em>
                  <br />
                  {String(detalleSolicitud.destino_fondos)}
                </p>
              )}
              <div className="acciones">
                {!analizando ? (
                  <button onClick={analizar}>Analizar solicitud</button>
                ) : (
                  <button className="cancelar" onClick={cancelar}>
                    Cancelar generacion
                  </button>
                )}
              </div>
            </div>

            {veredictos && <PanelVeredictos veredictos={veredictos} />}

            <div className="feed-actividad">
              <h3>
                Actividad del agente
                {pasos.length > 0 && (
                  <span className="totales-feed">
                    {pasos.length} llamadas · {pasos.reduce((s, p) => s + (p.latencia_ms ?? 0), 0)} ms · $
                    {pasos.reduce((s, p) => s + (p.costo_estimado_usd ?? 0), 0).toFixed(5)} estimado
                  </span>
                )}
              </h3>
              {pasos.length === 0 && !analizando && <p className="vacio">Aun no se ha ejecutado el analisis.</p>}
              <ol>
                {pasos.map((p, i) => (
                  <PasoItem key={i} paso={p} />
                ))}
                {analizando && <li className="pensando">Ejecutando siguiente herramienta…</li>}
              </ol>
            </div>

            {dictamen && (
              <PanelDictamen
                dictamen={dictamen}
                estado={estadoDictamen}
                pidiendoSegundoAnalisis={pidiendoSegundoAnalisis}
                errorSegundoAnalisis={errorSegundoAnalisis}
                onConfirmar={confirmar}
                onPedirSegundoAnalisis={pedirSegundoAnalisis}
              />
            )}

            {dictamenesSolicitud.length > 1 && <ComparacionDictamenes dictamenes={dictamenesSolicitud} />}
          </>
        )}
      </main>
    </div>
  );
}

// =============================================================================
// Panel de veredictos: la salida del motor de reglas generico
// (motor_reglas.ts), un veredicto por cada politica de tipo umbral
// numerico del corpus (reglas[]/excepciones[] en politicas.json). Estos
// veredictos NUNCA deciden el dictamen -- son los HECHOS ya resueltos en
// codigo que se inyectan en el contexto del LLM (ver agente.ts). Mostrarlos
// aca deja visible exactamente que informacion tuvo el modelo antes de
// razonar, no una decision tomada sin el.
//
// aplicable=false significa que esa politica no le corresponde a esta
// solicitud (por ejemplo, una politica sobre solicitudes sin garantia
// cuando esta si tiene garantia) -- se muestra aparte, sin implicar ni
// exito ni fallo.
// =============================================================================
function PanelVeredictos({ veredictos }: { veredictos: ResultadoMotor }) {
  const aplicables = veredictos.veredictos.filter((v) => v.aplicable);
  const noAplicables = veredictos.veredictos.filter((v) => !v.aplicable);
  const [expandido, setExpandido] = useState<string | null>(null);

  return (
    <div className="panel-veredictos">
      <h3>
        Veredictos de politicas (motor de reglas){" "}
        <span className="badge-sin-ia">precalculado en codigo, inyectado al agente</span>
      </h3>
      <ol className="lista-veredictos">
        {aplicables.map((v) => (
          <li
            key={v.id_politica}
            className={v.cumple ? "ok" : "fallo"}
            onClick={() => setExpandido(expandido === v.id_politica ? null : v.id_politica)}
          >
            <span className="check-icono">{v.cumple ? "✓" : "✕"}</span>
            <span className="check-etiqueta">{v.seccion}</span>
            <span className="check-politica">{v.id_politica}</span>
            {expandido === v.id_politica && (
              <p className="check-detalle">
                {v.texto_literal}
                <br />
                <code>{v.detalle}</code>
              </p>
            )}
          </li>
        ))}
      </ol>
      {noAplicables.length > 0 && (
        <details className="veredictos-no-aplicables">
          <summary>{noAplicables.length} politicas no aplicables a esta solicitud</summary>
          <ul>
            {noAplicables.map((v) => (
              <li key={v.id_politica}>
                <span className="check-politica">{v.id_politica}</span> {v.seccion}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="veredictos-hechos">
        <summary>Hechos resueltos (usados por otras politicas, p. ej. monto_recomendado)</summary>
        <pre>{JSON.stringify(veredictos.hechos, null, 2)}</pre>
      </details>
    </div>
  );
}

// =============================================================================
// Cuando hay mas de un dictamen para la misma solicitud (el analisis
// original + un segundo analisis pedido manualmente), se muestran lado a
// lado. Nunca se sobreescribe uno con otro.
// =============================================================================
function ComparacionDictamenes({ dictamenes }: { dictamenes: DictamenPersistido[] }) {
  return (
    <div className="comparacion-dictamenes">
      <h3>Comparacion de dictamenes para esta solicitud</h3>
      <div className="comparacion-grid">
        {dictamenes.map((d) => (
          <div key={d.id_dictamen} className="comparacion-item">
            <div className="comparacion-origen">Agente ({d.modelo})</div>
            <div className={`decision-badge ${d.decision === "APROBADO" ? "verde" : d.decision === "RECHAZADO" ? "rojo" : "ambar"}`}>
              {d.decision.replace(/_/g, " ")}
            </div>
            <p>Monto: {d.monto_recomendado ? `Q${d.monto_recomendado}` : "—"}</p>
            <p>Estado: {d.estado}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function PasoItem({ paso }: { paso: PasoHerramienta }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <li>
      <button className="paso-toggle" onClick={() => setAbierto((v) => !v)}>
        <code>{paso.herramienta}</code>
        <span className="paso-metricas">
          {paso.latencia_ms !== undefined && `${paso.latencia_ms} ms`}
          {paso.costo_estimado_usd !== undefined && ` · $${paso.costo_estimado_usd.toFixed(5)}`}
          {" · "}
          {abierto ? "ocultar" : "ver detalle"}
        </span>
      </button>
      {abierto && (
        <pre className="paso-detalle">
          {JSON.stringify({ argumentos: paso.argumentos, resultado: paso.resultado }, null, 2)}
        </pre>
      )}
    </li>
  );
}

// =============================================================================
// Panel de dictamen en vivo (5.3.8). Muestra el objeto estructurado, las
// citas de politica con id+seccion, el nivel de confianza, y exige
// confirmacion explicita cuando el guardarrail G4 lo marco pendiente.
// =============================================================================
function PanelDictamen({
  dictamen,
  estado,
  pidiendoSegundoAnalisis,
  errorSegundoAnalisis,
  onConfirmar,
  onPedirSegundoAnalisis,
}: {
  dictamen: Dictamen;
  estado: string | null;
  pidiendoSegundoAnalisis: boolean;
  errorSegundoAnalisis: string | null;
  onConfirmar: () => void;
  onPedirSegundoAnalisis: () => void;
}) {
  const colorDecision =
    dictamen.decision === "APROBADO" ? "verde" : dictamen.decision === "RECHAZADO" ? "rojo" : "ambar";

  return (
    <div className="panel-dictamen">
      <h3>Dictamen preliminar</h3>
      <div className={`decision-badge ${colorDecision}`}>{dictamen.decision.replace(/_/g, " ")}</div>

      <dl className="grid-indicadores">
        <div>
          <dt>Razon de endeudamiento</dt>
          <dd>{dictamen.indicadores.razon_endeudamiento}</dd>
        </div>
        <div>
          <dt>Margen neto</dt>
          <dd>{dictamen.indicadores.margen_neto}</dd>
        </div>
        <div>
          <dt>Cobertura servicio deuda</dt>
          <dd>{dictamen.indicadores.cobertura_servicio_deuda}</dd>
        </div>
        <div>
          <dt>Monto / ventas</dt>
          <dd>{dictamen.indicadores.relacion_monto_ventas}</dd>
        </div>
        <div>
          <dt>Antiguedad (meses)</dt>
          <dd>{dictamen.indicadores.antiguedad_meses}</dd>
        </div>
      </dl>

      <p>
        Monto recomendado: <strong>{dictamen.monto_recomendado ? `Q${dictamen.monto_recomendado}` : "—"}</strong>
        {"  ·  "}Plazo: <strong>{dictamen.plazo_recomendado_meses ?? "—"} meses</strong>
      </p>
      <p>
        Riesgo: <strong>{dictamen.nivel_riesgo}</strong>
        {"  ·  "}Confianza: <strong>{(dictamen.confianza * 100).toFixed(0)}%</strong>
      </p>

      <h4>Politicas citadas</h4>
      <ul className="citas">
        {dictamen.politicas_citadas.map((c) => (
          <li key={c.id_politica}>
            <strong>{c.id_politica}</strong> — {c.seccion}
            <p>{c.texto_literal}</p>
          </li>
        ))}
      </ul>

      <h4>Motivos</h4>
      <ul>
        {dictamen.motivos.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>

      <div className="confirmacion">
        {estado === "PENDIENTE_AUTORIZACION" && (
          <>
            <p className="aviso">
              Este dictamen requiere autorizacion humana explicita (guardarrail G4: monto &gt; Q250,000 o riesgo
              ALTO). No queda en firme hasta que un analista lo confirme.
            </p>
            <button onClick={onConfirmar}>Confirmar dictamen como analista</button>
          </>
        )}
        {estado === "EN_FIRME" && <p className="aviso ok">Dictamen en firme.</p>}
      </div>

      <div className="segundo-analisis">
        <button className="secundario" onClick={onPedirSegundoAnalisis} disabled={pidiendoSegundoAnalisis}>
          {pidiendoSegundoAnalisis ? "Consultando al agente…" : "Pedir un segundo analisis del agente"}
        </button>
        <p className="nota-segundo-analisis">
          Nunca reemplaza este dictamen: crea uno nuevo para comparar lado a lado.
        </p>
        {errorSegundoAnalisis && (
          <p className="error-segundo-analisis">
            No se pudo completar el segundo analisis: {errorSegundoAnalisis}{" "}
            <button className="reintentar" onClick={onPedirSegundoAnalisis}>
              Reintentar
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// Vista de metricas de cartera (5.3.8): tres indicadores minimos.
// =============================================================================
function VistaMetricas() {
  const [metricas, setMetricas] = useState<Metricas | null>(null);

  useEffect(() => {
    fetch(`${API}/api/metricas`)
      .then((r) => r.json())
      .then(setMetricas);
  }, []);

  if (!metricas) return <p className="vacio">Cargando metricas…</p>;

  return (
    <div className="vista-metricas">
      <div className="tarjeta">
        <h3>Solicitudes por estado</h3>
        <ul>
          {metricas.solicitudes_por_estado.map((e) => (
            <li key={e.estado}>
              {e.estado}: <strong>{e.total}</strong>
            </li>
          ))}
        </ul>
      </div>
      <div className="tarjeta">
        <h3>Monto promedio recomendado</h3>
        <p className="numero-grande">Q{metricas.monto_promedio_recomendado.toFixed(2)}</p>
      </div>
      <div className="tarjeta">
        <h3>Tasa de escalamiento</h3>
        <p className="numero-grande">{(metricas.tasa_escalamiento * 100).toFixed(1)}%</p>
      </div>
      <div className="tarjeta">
        <h3>Solicitudes por decision</h3>
        <ul>
          {metricas.solicitudes_por_decision.map((d) => (
            <li key={d.decision}>
              {d.decision}: <strong>{d.total}</strong>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
