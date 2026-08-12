import { useCallback, useRef, useState } from "react";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import type { Dictamen } from "@origination/contract";

export type AgentStep = {
  herramienta: string;
  argumentos: unknown;
  resultado: unknown;
  tokens_entrada: number;
  tokens_salida: number;
  latencia_ms: number;
  costo_estimado_usd: number;
};

type AnalysisStreamState = {
  status: "idle" | "streaming" | "done" | "error" | "cancelled";
  sessionId: string | null;
  steps: AgentStep[];
  dictamen: Dictamen | null;
  finalEstado: string | null;
  errorMessage: string | null;
};

const INITIAL_STATE: AnalysisStreamState = {
  status: "idle",
  sessionId: null,
  steps: [],
  dictamen: null,
  finalEstado: null,
  errorMessage: null,
};

export function useAnalysisStream(idSolicitud: string, onFinished?: () => void) {
  const [state, setState] = useState<AnalysisStreamState>(INITIAL_STATE);
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  const start = useCallback(async () => {
    setState({ ...INITIAL_STATE, status: "streaming" });
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await fetchEventSource("/api/proxy/chat/analizar", {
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
            sessionIdRef.current = payload.session_id;
            setState((s) => ({ ...s, sessionId: payload.session_id }));
          } else if (ev.event === "paso_herramienta") {
            setState((s) => ({ ...s, steps: [...s.steps, payload] }));
          } else if (ev.event === "dictamen_final") {
            setState((s) => ({ ...s, dictamen: payload }));
          } else if (ev.event === "fin") {
            setState((s) => ({ ...s, status: "done", finalEstado: payload.estado }));
            onFinished?.();
          } else if (ev.event === "error") {
            setState((s) => ({ ...s, status: "error", errorMessage: payload.mensaje }));
          }
        },
        onerror(err) {
          if (controller.signal.aborted) throw err;
          setState((s) => ({ ...s, status: "error", errorMessage: (err as Error).message }));
          throw err;
        },
      });
    } catch {
      if (controller.signal.aborted) {
        setState((s) => (s.status === "done" ? s : { ...s, status: "cancelled" }));
      }
    }
  }, [idSolicitud, onFinished]);

  const cancel = useCallback(async () => {
    abortRef.current?.abort();
    const sessionId = sessionIdRef.current;
    if (sessionId) {
      await fetch(`/api/proxy/chat/cancelar/${sessionId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(
        () => {}
      );
    }
  }, []);

  const reset = useCallback(() => {
    setState(INITIAL_STATE);
    sessionIdRef.current = null;
  }, []);

  return { ...state, start, cancel, reset };
}
