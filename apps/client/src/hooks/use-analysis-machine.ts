import { useCallback, useEffect, useReducer, useRef } from "react";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { tsr } from "@/lib/tsr";
import type { Dictamen } from "@origination/contract";

export type AnalysisStep = {
  herramienta: string;
  argumentos?: unknown;
  resultado?: unknown;
  tokens_entrada: number;
  tokens_salida: number;
  latencia_ms: number;
  costo_estimado_usd: number;
};

// One machine, one status at a time -- replaces two separately-tracked
// hooks (live SSE vs. reconnect-poll) whose independent status enums kept
// drifting out of sync with each other (stale UI after cancel, dictamen
// dropped on handoff). `live` and `polling` are distinct states because
// they have different data sources (server push vs. client poll), not a
// single "streaming" state with a hidden boolean flag next to it.
type State =
  | { status: "checking" }
  | { status: "idle" }
  // `generation` increments on every START. It's the effect's re-run key --
  // sessionId fills in asynchronously (from the "sesion" SSE event) after
  // the connection is already open, so the effect can't depend on sessionId
  // without treating "sessionId just got set" as "start a new connection"
  // and immediately aborting the one that just opened.
  | { status: "live"; generation: number; sessionId: string; steps: AnalysisStep[] }
  | { status: "polling"; sessionId: string; steps: AnalysisStep[] }
  | { status: "cancelling"; sessionId: string; steps: AnalysisStep[] }
  | { status: "cancelled" }
  | { status: "done"; dictamen: Dictamen; finalEstado: string }
  | { status: "error"; message: string };

type Event =
  | { type: "CHECK_RESULT"; sessionId: string | null }
  | { type: "START"; generation: number }
  | { type: "SSE_SESSION"; generation: number; sessionId: string }
  | { type: "STEP"; generation: number; step: AnalysisStep }
  | { type: "STEPS_REPLACED"; steps: AnalysisStep[] }
  | { type: "SSE_DONE"; generation: number; dictamen: Dictamen; estado: string }
  | { type: "SSE_ERROR"; generation: number; message: string }
  | { type: "POLL_STILL_ACTIVE" }
  | { type: "POLL_RESOLVED"; dictamen: Dictamen | null; finalEstado: string | null }
  | { type: "CANCEL" }
  | { type: "CANCEL_CONFIRMED" };

function reducer(state: State, event: Event): State {
  switch (event.type) {
    case "CHECK_RESULT":
      if (state.status !== "checking") return state;
      return event.sessionId ? { status: "polling", sessionId: event.sessionId, steps: [] } : { status: "idle" };

    case "START":
      if (state.status !== "idle" && state.status !== "cancelled" && state.status !== "done" && state.status !== "error") return state;
      return { status: "live", generation: event.generation, sessionId: "", steps: [] };

    case "SSE_SESSION":
      if (state.status !== "live" || state.generation !== event.generation) return state;
      return { ...state, sessionId: event.sessionId };

    case "STEP":
      // STEP only ever comes from the live SSE effect (polling uses
      // STEPS_REPLACED instead) -- reject unconditionally if we're not
      // "live" in this exact generation, so a stale event from an aborted
      // connection can never leak a step into a later polling/live state.
      if (state.status !== "live" || state.generation !== event.generation) return state;
      return { ...state, steps: [...state.steps, event.step] };

    case "STEPS_REPLACED":
      if (state.status !== "polling") return state;
      return { ...state, steps: event.steps };

    case "SSE_DONE":
      if (state.status !== "live" || state.generation !== event.generation) return state;
      return { status: "done", dictamen: event.dictamen, finalEstado: event.estado };

    case "SSE_ERROR":
      if (state.status !== "live" || state.generation !== event.generation) return state;
      return { status: "error", message: event.message };

    case "POLL_STILL_ACTIVE":
      return state;

    case "POLL_RESOLVED":
      if (state.status !== "polling") return state;
      return event.dictamen
        ? { status: "done", dictamen: event.dictamen, finalEstado: event.finalEstado ?? "" }
        : { status: "error", message: "El análisis se interrumpió sin generar un dictamen." };

    case "CANCEL":
      if (state.status !== "live" && state.status !== "polling") return state;
      return { status: "cancelling", sessionId: state.sessionId, steps: state.steps };

    case "CANCEL_CONFIRMED":
      if (state.status !== "cancelling") return state;
      return { status: "cancelled" };

    default:
      return state;
  }
}

const POLL_MS = 2000;

/**
 * Owns the full lifecycle of an in-progress analysis for one solicitud:
 * checking for an already-running session on mount, a live SSE stream once
 * the user starts one, poll-based reconnection to a session found already
 * running, and cancellation of either. See the state chart in the module
 * comment above -- every transition goes through the single reducer, so
 * there's exactly one status at any instant instead of two hooks whose
 * enums can disagree.
 */
export function useAnalysisMachine(idSolicitud: string, onSettled?: () => void) {
  const [state, dispatch] = useReducer(reducer, { status: "checking" });
  const abortRef = useRef<AbortController | null>(null);
  const pendingDictamenRef = useRef<Dictamen | null>(null);
  const generationRef = useRef(0);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  // Mount-time check: is a session already running for this solicitud?
  useEffect(() => {
    let cancelled = false;
    tsr.getActiveAnalysis.query({ params: { id: idSolicitud } }).then((res) => {
      if (cancelled) return;
      dispatch({ type: "CHECK_RESULT", sessionId: res.status === 200 ? res.body.session_id : null });
    });
    return () => {
      cancelled = true;
    };
  }, [idSolicitud]);

  // Drive the live SSE connection. Keyed on `generation`, NOT on sessionId --
  // sessionId fills in asynchronously after the connection is already open
  // (from the "sesion" SSE event), so depending on it would make this effect
  // re-run and abort the very connection that just opened the moment that
  // event arrives. `generation` only changes on a genuinely new START.
  const liveGeneration = state.status === "live" ? state.generation : null;
  useEffect(() => {
    if (liveGeneration === null) return;
    const generation = liveGeneration;

    const controller = new AbortController();
    abortRef.current = controller;
    pendingDictamenRef.current = null;

    fetchEventSource("/api/proxy/chat/analizar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id_solicitud: idSolicitud }),
      signal: controller.signal,
      openWhenHidden: true,
      async onopen(res) {
        if (!res.ok) throw new Error(`Stream failed to open: ${res.status}`);
      },
      onmessage(ev) {
        const payload = JSON.parse(ev.data);
        if (ev.event === "sesion") {
          dispatch({ type: "SSE_SESSION", generation, sessionId: payload.session_id });
        } else if (ev.event === "paso_herramienta") {
          dispatch({ type: "STEP", generation, step: payload });
        } else if (ev.event === "dictamen_final") {
          // "dictamen_final" and "fin" are two separate SSE events -- the
          // dictamen object arrives first, "fin" only carries the estado.
          // Hold it here until "fin" lands so SSE_DONE can carry both at once.
          pendingDictamenRef.current = payload;
        } else if (ev.event === "fin") {
          if (pendingDictamenRef.current) {
            dispatch({ type: "SSE_DONE", generation, dictamen: pendingDictamenRef.current, estado: payload.estado });
            pendingDictamenRef.current = null;
          } else {
            // "fin" with no dictamen_final preceding it means the stream
            // terminated on an error path -- without this, the machine would
            // stay wedged in "live" forever with nothing left to dispatch.
            dispatch({ type: "SSE_ERROR", generation, message: "El análisis terminó sin generar un dictamen." });
          }
        } else if (ev.event === "error") {
          dispatch({ type: "SSE_ERROR", generation, message: payload.mensaje });
        }
      },
      onerror(err) {
        if (controller.signal.aborted) throw err;
        dispatch({ type: "SSE_ERROR", generation, message: (err as Error).message });
        throw err;
      },
    }).catch(() => {
      // aborted or terminal error -- already dispatched above, or CANCEL handled it
    });

    return () => controller.abort();
  }, [liveGeneration, idSolicitud]);

  // Drive the reconnect poll loop whenever we're in `polling`. `timer` is
  // local to this effect run, not a shared ref -- a shared ref would let one
  // effect instance's cleanup clear a DIFFERENT instance's in-flight timer
  // (reachable under React Strict Mode's dev double-invoke).
  useEffect(() => {
    if (state.status !== "polling") return;
    const sessionId = state.sessionId;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function tick() {
      const [eventsRes, decisionsRes, activeRes] = await Promise.all([
        tsr.getObservabilityEventsBySession.query({ params: { sessionId } }),
        tsr.getDecisionsForCreditRequest.query({ params: { id: idSolicitud } }),
        tsr.getActiveAnalysis.query({ params: { id: idSolicitud } }),
      ]);
      if (stopped) return;

      if (eventsRes.status === 200) dispatch({ type: "STEPS_REPLACED", steps: eventsRes.body });

      const stillActive = activeRes.status === 200 && activeRes.body.session_id != null;
      if (!stillActive) {
        const latest = decisionsRes.status === 200 ? decisionsRes.body[decisionsRes.body.length - 1] : undefined;
        dispatch({ type: "POLL_RESOLVED", dictamen: latest ?? null, finalEstado: latest?.estado ?? null });
        return;
      }
      dispatch({ type: "POLL_STILL_ACTIVE" });
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    }

    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [state.status, idSolicitud]);

  // Fire the completion callback exactly once per settle.
  const prevStatusRef = useRef(state.status);
  useEffect(() => {
    if (state.status === "done" && prevStatusRef.current !== "done") onSettledRef.current?.();
    prevStatusRef.current = state.status;
  }, [state.status]);

  const start = useCallback(() => {
    generationRef.current += 1;
    dispatch({ type: "START", generation: generationRef.current });
  }, []);

  const cancel = useCallback(async () => {
    if (state.status !== "live" && state.status !== "polling") return;
    dispatch({ type: "CANCEL" });
    abortRef.current?.abort();

    // sessionId can still be "" here: the user can click Cancel before the
    // "sesion" SSE event has landed, in which case the client never learned
    // the session id and aborting the local fetch alone would leave the
    // backend's Gemini call running unaware. Fall back to looking the
    // session up by id_solicitud so the server-side abort still happens.
    let sessionId = state.sessionId;
    if (!sessionId) {
      const active = await tsr.getActiveAnalysis.query({ params: { id: idSolicitud } }).catch(() => null);
      sessionId = active?.status === 200 ? active.body.session_id ?? "" : "";
    }
    if (sessionId) {
      await Promise.race([
        tsr.cancelChat.mutate({ params: { sessionId }, body: {} }),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]).catch(() => {});
    }
    dispatch({ type: "CANCEL_CONFIRMED" });
  }, [state, idSolicitud]);

  return { state, start, cancel };
}
