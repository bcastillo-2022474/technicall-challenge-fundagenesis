import { useEffect, useRef, useState } from "react";
import type { Dictamen, Metricas, PasoHerramienta, Solicitud } from "./types";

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
// Vista de analisis: lista de solicitudes + chat en streaming + panel de
// dictamen en vivo. El "sistema no reemplaza al analista" se ve aqui en que
// el dictamen queda PENDIENTE_AUTORIZACION y requiere click explicito para
// pasar a EN_FIRME (guardarrail G4).
// =============================================================================
function VistaAnalisis() {
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [seleccionada, setSeleccionada] = useState<Solicitud | null>(null);
  const [detalleSolicitud, setDetalleSolicitud] = useState<Record<string, unknown> | null>(null);
  const [pasos, setPasos] = useState<PasoHerramienta[]>([]);
  const [dictamen, setDictamen] = useState<Dictamen | null>(null);
  const [idDictamen, setIdDictamen] = useState<string | null>(null);
  const [estadoDictamen, setEstadoDictamen] = useState<string | null>(null);
  const [analizando, setAnalizando] = useState(false);
  const sessionIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch(`${API}/api/solicitudes`)
      .then((r) => r.json())
      .then(setSolicitudes);
  }, []);

  async function seleccionarSolicitud(s: Solicitud) {
    setSeleccionada(s);
    setPasos([]);
    setDictamen(null);
    setIdDictamen(null);
    setEstadoDictamen(null);
    const detalle = await fetch(`${API}/api/solicitudes/${s.id_solicitud}`).then((r) => r.json());
    setDetalleSolicitud(detalle);
  }

  async function analizar() {
    if (!seleccionada) return;
    setPasos([]);
    setDictamen(null);
    setAnalizando(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await fetch(`${API}/api/chat/analizar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id_solicitud: seleccionada.id_solicitud }),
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

          if (evento === "paso_herramienta") setPasos((prev) => [...prev, data]);
          if (evento === "dictamen_final") setDictamen(data);
          if (evento === "fin") {
            setIdDictamen(data.id_dictamen);
            setEstadoDictamen(data.estado);
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") console.error(err);
    } finally {
      setAnalizando(false);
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

            {dictamen && <PanelDictamen dictamen={dictamen} estado={estadoDictamen} onConfirmar={confirmar} />}
          </>
        )}
      </main>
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
  onConfirmar,
}: {
  dictamen: Dictamen;
  estado: string | null;
  onConfirmar: () => void;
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
