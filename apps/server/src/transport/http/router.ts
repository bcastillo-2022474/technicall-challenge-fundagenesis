import { initServer } from "@ts-rest/express";
import { randomUUID } from "node:crypto";
import { contract } from "@origination/contract";
import { createContext } from "@server/kernel/context.js";
import type { Container } from "@server/container.js";
import { toHttp } from "./to-http.js";

const s = initServer();

export function buildRouter(container: Container) {
  return s.router(contract, {
    listCreditRequests: async ({ query }) => {
      const ctx = createContext();
      const result = container.listSolicitudes(ctx, query.filtro);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    getCreditRequest: async ({ params }) => {
      const ctx = createContext();
      const result = container.getSolicitud(ctx, params.id);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value.solicitud };
    },

    getSolicitudDetail: async ({ params }) => {
      const ctx = createContext();
      const result = container.getSolicitudDetail(ctx, params.id);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    analyzeCreditRequest: async ({ params }) => {
      const ctx = createContext();
      const session_id = randomUUID();
      const result = await container.analyzeSolicitud(ctx, { id_solicitud: params.id, session_id });
      if (result.isErr()) return toHttp(result.error);
      return {
        status: 200,
        body: {
          dictamen: result.value.dictamen,
          registro: { ok: true as const, ...result.value.registro },
          session_id,
        },
      };
    },

    getDecisionsForCreditRequest: async ({ params }) => {
      const ctx = createContext();
      const result = container.getDictamenesPorSolicitud(ctx, params.id);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    confirmDecision: async ({ params }) => {
      const ctx = createContext();
      const result = container.confirmDictamen(ctx, params.id);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: { ok: true, estado: "EN_FIRME" } };
    },

    listDecisions: async () => {
      const ctx = createContext();
      const result = container.listDictamenes(ctx);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    getDecision: async ({ params }) => {
      const ctx = createContext();
      const result = container.getDictamen(ctx, params.id);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    getMetrics: async () => {
      const ctx = createContext();
      const result = container.getMetricas(ctx, {});
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    getObservabilityEventsBySession: async ({ params }) => {
      const ctx = createContext();
      const result = container.getEventosPorSesion(ctx, params.sessionId);
      if (result.isErr()) return toHttp(result.error);
      return { status: 200, body: result.value };
    },

    cancelChat: async ({ params }) => {
      cancelActiveStream(params.sessionId);
      return { status: 200, body: { ok: true } };
    },

    getActiveAnalysis: async ({ params }) => {
      const session_id = findActiveStreamBySolicitud(params.id);
      return { status: 200, body: { session_id } };
    },
  });
}

// SSE cancellation registry: shared between the streaming route (registers
// an AbortController per session, tagged with the solicitud it's analyzing)
// and cancelChat above (aborts it). Real cooperative cancellation -- aborting
// here actually stops the in-flight Gemini call via Context.signal, not just
// the client-visible stream. Also backs getActiveAnalysis, which lets a
// client that reloaded mid-stream discover it should reconnect instead of
// showing an idle "start analysis" state (in-memory only -- a process
// restart loses this, same as the abort controllers themselves).
type ActiveStream = { controller: AbortController; id_solicitud: string };
const activeStreams = new Map<string, ActiveStream>();

export function registerActiveStream(session_id: string, id_solicitud: string, controller: AbortController): void {
  activeStreams.set(session_id, { controller, id_solicitud });
}

export function cancelActiveStream(session_id: string): void {
  activeStreams.get(session_id)?.controller.abort();
  activeStreams.delete(session_id);
}

export function unregisterActiveStream(session_id: string): void {
  activeStreams.delete(session_id);
}

function findActiveStreamBySolicitud(id_solicitud: string): string | null {
  for (const [session_id, stream] of activeStreams) {
    if (stream.id_solicitud === id_solicitud) return session_id;
  }
  return null;
}
