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
  });
}

// SSE cancellation registry: shared between the streaming route (registers
// an AbortController per session) and cancelChat above (aborts it). Real
// cooperative cancellation -- aborting here actually stops the in-flight
// Gemini call via Context.signal, not just the client-visible stream.
const activeStreams = new Map<string, AbortController>();

export function registerActiveStream(session_id: string, controller: AbortController): void {
  activeStreams.set(session_id, controller);
}

export function cancelActiveStream(session_id: string): void {
  activeStreams.get(session_id)?.abort();
  activeStreams.delete(session_id);
}

export function unregisterActiveStream(session_id: string): void {
  activeStreams.delete(session_id);
}
