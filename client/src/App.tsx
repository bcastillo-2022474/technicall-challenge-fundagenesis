import { useEffect, useRef, useState } from "react";
import type {
  Dictamen,
  DictamenPersistido,
  Metricas,
  PasoHerramienta,
  ResultadoReglasDeterministas,
  Solicitud,
  VeredictoRegla,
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
// Vista de analisis. Dos rutas posibles al hacer click en "Analizar":
//
// 1. FAST-PATH (mayoria de los casos, ~88% en el dataset sintetico): el
//    servidor resuelve TODO en codigo (POST /resolver), sin tocar el LLM.
//    El frontend anima el checklist de veredictos (ya calculados, solo se
//    revelan en secuencia para que se perciba como "el sistema revisando
//    cosas" en vez de una respuesta instantanea sin contexto) y muestra el
//    dictamen ya persistido, marcado explicitamente "resuelto por reglas,
//    sin intervencion de IA".
// 2. AGENTE (el resto): cuando el servidor devuelve resuelto=false (el
//    destino_fondos no se pudo clasificar y el plazo importa), cae al
//    flujo de streaming existente con el agente LLM real.
//
// En cualquiera de los dos casos, el analista puede pedir un segundo
// analisis del agente sobre el mismo caso (incluso si ya fue resuelto por
// reglas) -- eso NUNCA sobreescribe el dictamen existente, crea uno nuevo
// para comparar lado a lado.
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
  const [resueltoPorReglas, setResueltoPorReglas] = useState(false);
  const [veredictos, setVeredictos] = useState<ResultadoReglasDeterministas | null>(null);
  const [dictamenesSolicitud, setDictamenesSolicitud] = useState<DictamenPersistido[]>([]);
  const [pidiendoAsistente, setPidiendoAsistente] = useState(false);
  const [errorAsistente, setErrorAsistente] = useState<string | null>(null);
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
    setDictamen(null);
    setIdDictamen(null);
    setEstadoDictamen(null);
    setResueltoPorReglas(false);
    setVeredictos(null);
    setDictamenesSolicitud([]);
    setErrorAsistente(null);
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

    try {
      // Paso 1: intentar el fast-path determinista, siempre primero.
      const resp = await fetch(`${API}/api/solicitudes/${idSolicitudDeEstaLlamada}/resolver`, { method: "POST" });
      const data = await resp.json();

      // Si el analista ya selecciono otra solicitud mientras esta peticion
      // estaba en curso, esta respuesta quedo obsoleta -- no pisar el
      // estado de lo que se ve en pantalla ahora. Se compara contra el
      // ref (siempre actualizado), NO contra `seleccionada` (que quedo
      // congelado al valor que tenia cuando se creo esta funcion).
      if (seleccionadaIdRef.current !== idSolicitudDeEstaLlamada) return;

      setVeredictos(data.veredictos);

      if (data.resuelto) {
        setResueltoPorReglas(true);
        setDictamen(data.dictamen);
        setIdDictamen(data.registro?.id_dictamen ?? null);
        setEstadoDictamen(data.registro?.estado ?? null);
        setAnalizando(false);
        await cargarDictamenesSolicitud(idSolicitudDeEstaLlamada);
        return;
      }

      // Paso 2: el codigo no pudo resolverlo -> flujo de streaming con el agente.
      await ejecutarAgenteStreaming(idSolicitudDeEstaLlamada);
    } catch (err) {
      if ((err as Error).name !== "AbortError") console.error(err);
      setAnalizando(false);
    }
  }

  async function ejecutarAgenteStreaming(idSolicitud: string) {
    const controller = new AbortController();
    abortRef.current = controller;

    const resp = await fetch(`${API}/api/chat/analizar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id_solicitud: idSolicitud }),
      signal: controller.signal,
    });
    sessionIdRef.current = resp.headers.get("X-Session-Id");

    const reader = resp.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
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
            cargarDictamenesSolicitud(idSolicitud);
          }
        }
      }
    } finally {
      setAnalizando(false);
    }
  }

  async function pedirAnalisisAsistente() {
    if (!seleccionada) return;
    const idSolicitudDeEstaLlamada = seleccionada.id_solicitud;
    setPidiendoAsistente(true);
    setErrorAsistente(null);
    try {
      const resp = await fetch(`${API}/api/solicitudes/${idSolicitudDeEstaLlamada}/analizar-con-asistente`, {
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
        setErrorAsistente(r.error ?? `El asistente no pudo completar el analisis (HTTP ${resp.status}).`);
        return;
      }
      await cargarDictamenesSolicitud(idSolicitudDeEstaLlamada);
    } catch (err) {
      setErrorAsistente(`No se pudo contactar al servidor: ${(err as Error).message}`);
    } finally {
      setPidiendoAsistente(false);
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

            {resueltoPorReglas && veredictos ? (
              <ChecklistDeterminista veredictos={veredictos} />
            ) : (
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
            )}

            {dictamen && (
              <PanelDictamen
                dictamen={dictamen}
                estado={estadoDictamen}
                resueltoPorReglas={resueltoPorReglas}
                pidiendoAsistente={pidiendoAsistente}
                errorAsistente={errorAsistente}
                onConfirmar={confirmar}
                onPedirAsistente={pedirAnalisisAsistente}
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
// Checklist de veredictos deterministas: revela cada item en secuencia
// (~110ms entre items) para que el fast-path se perciba como "el sistema
// revisando cosas" en vez de una respuesta instantanea sin contexto. Los
// veredictos ya estan calculados de antemano -- esto es una animacion de
// revelacion, no una simulacion de trabajo que no ocurrio.
// =============================================================================
function ChecklistDeterminista({ veredictos }: { veredictos: ResultadoReglasDeterministas }) {
  const items: { etiqueta: string; v: VeredictoRegla }[] = [
    { etiqueta: "Consistencia de datos financieros", v: veredictos.datos_financieros_consistentes },
    { etiqueta: "Antiguedad del negocio", v: veredictos.elegibilidad_antiguedad },
    { etiqueta: "Score de historial", v: veredictos.score_historial },
    { etiqueta: "Restriccion de sector", v: veredictos.sector_restringido },
    { etiqueta: "Razon de endeudamiento", v: veredictos.razon_endeudamiento },
    { etiqueta: "Cobertura de servicio de deuda", v: veredictos.cobertura_servicio_deuda },
    { etiqueta: "Margen neto", v: veredictos.margen_neto },
    { etiqueta: "Relacion monto / ventas", v: veredictos.relacion_monto_ventas },
    { etiqueta: "Tope de monto por ventas", v: veredictos.tope_monto_por_ventas },
  ];
  if (veredictos.tope_monto_sin_garantia) {
    items.push({ etiqueta: "Tope de monto sin garantia", v: veredictos.tope_monto_sin_garantia });
  }

  const [visibles, setVisibles] = useState(0);

  useEffect(() => {
    setVisibles(0);
    const total = items.length;
    let i = 0;
    const intervalo = setInterval(() => {
      i++;
      setVisibles(i);
      if (i >= total) clearInterval(intervalo);
    }, 110);
    return () => clearInterval(intervalo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veredictos]);

  return (
    <div className="checklist-determinista">
      <h3>
        Verificacion de politicas <span className="badge-sin-ia">resuelto por reglas · sin intervencion de IA</span>
      </h3>
      <ol>
        {items.slice(0, visibles).map((item, i) => (
          <li key={i} className={item.v.cumple ? "ok" : "fallo"}>
            <span className="check-icono">{item.v.cumple ? "✓" : "✕"}</span>
            <span className="check-etiqueta">{item.etiqueta}</span>
            <span className="check-politica">{item.v.id_politica}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// =============================================================================
// Cuando hay mas de un dictamen para la misma solicitud (el resuelto por
// reglas + uno pedido manualmente al agente, o viceversa), se muestran
// lado a lado. Nunca se sobreescribe uno con otro.
// =============================================================================
function ComparacionDictamenes({ dictamenes }: { dictamenes: DictamenPersistido[] }) {
  return (
    <div className="comparacion-dictamenes">
      <h3>Comparacion de dictamenes para esta solicitud</h3>
      <div className="comparacion-grid">
        {dictamenes.map((d) => (
          <div key={d.id_dictamen} className="comparacion-item">
            <div className="comparacion-origen">
              {d.modelo === "ninguno-regla-determinista" ? "Resuelto por reglas" : `Agente (${d.modelo})`}
            </div>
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
  resueltoPorReglas,
  pidiendoAsistente,
  errorAsistente,
  onConfirmar,
  onPedirAsistente,
}: {
  dictamen: Dictamen;
  estado: string | null;
  resueltoPorReglas: boolean;
  pidiendoAsistente: boolean;
  errorAsistente: string | null;
  onConfirmar: () => void;
  onPedirAsistente: () => void;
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

      <div className="escotilla-asistente">
        <button className="secundario" onClick={onPedirAsistente} disabled={pidiendoAsistente}>
          {pidiendoAsistente
            ? "Consultando al asistente…"
            : resueltoPorReglas
              ? "Pedir un segundo analisis del asistente (IA)"
              : "Pedir un nuevo analisis del asistente"}
        </button>
        <p className="nota-escotilla">
          Nunca reemplaza este dictamen: crea uno nuevo para comparar lado a lado.
        </p>
        {errorAsistente && (
          <p className="error-escotilla">
            No se pudo completar el segundo analisis: {errorAsistente}{" "}
            <button className="reintentar" onClick={onPedirAsistente}>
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
