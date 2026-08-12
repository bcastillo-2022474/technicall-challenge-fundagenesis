import { initContract } from "@ts-rest/core";
import { z } from "zod";
import {
  DictamenSchema,
  DictamenPersistidoSchema,
  EventoObservabilidadSchema,
  IndicadoresSchema,
  MetricasCarteraSchema,
  ResultadoMotorSchema,
  SolicitudResumenSchema,
  SolicitudSchema,
} from "./schemas";

const c = initContract();

const ErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

// ---------------------------------------------------------------------------
// CQRS split: queries are pure reads (GET), commands are writes (POST). The
// one write that streams (POST /chat/analyze, SSE) is NOT modeled as a
// ts-rest route with a typed body — SSE is a different response protocol
// than a single JSON body, so it's wired directly in the Express transport
// layer (see transport/http) using this contract's schemas for its payload
// shape, but registered outside the ts-rest router. Everything else in this
// contract is a normal typed request/response.
// ---------------------------------------------------------------------------

export const contract = c.router({
  listCreditRequests: {
    method: "GET",
    path: "/solicitudes",
    query: z.object({
      filtro: z.enum(["sin_analizar", "pendiente_autorizacion"]).optional(),
    }),
    responses: { 200: z.array(SolicitudResumenSchema) },
    summary: "Lists credit requests still needing attention -- excludes dispatched (EN_FIRME) requests. Optional filtro narrows by analysis state (query, read)",
  },
  getCreditRequest: {
    method: "GET",
    path: "/solicitudes/:id",
    pathParams: z.object({ id: z.string().uuid() }),
    responses: { 200: SolicitudSchema, 404: ErrorSchema },
    summary: "Gets the complete detail of a credit request (query, read)",
  },
  getSolicitudDetail: {
    method: "GET",
    path: "/solicitudes/:id/detalle",
    pathParams: z.object({ id: z.string().uuid() }),
    responses: {
      200: z.object({ solicitud: SolicitudSchema, indicadores: IndicadoresSchema, veredictos: ResultadoMotorSchema }),
      404: ErrorSchema,
    },
    summary: "Bundled solicitud + precomputed indicators + rule verdicts, for the static detail panel before analysis runs (query)",
  },
  analyzeCreditRequest: {
    method: "POST",
    path: "/solicitudes/:id/analizar",
    pathParams: z.object({ id: z.string().uuid() }),
    body: z.object({}),
    responses: {
      200: z.object({
        dictamen: DictamenSchema,
        registro: z.object({ ok: z.boolean(), id_dictamen: z.string().optional(), estado: z.string().optional() }),
        session_id: z.string(),
      }),
      500: ErrorSchema,
    },
    summary: "Non-streaming analysis, idempotent per request (command)",
  },
  getDecisionsForCreditRequest: {
    method: "GET",
    path: "/solicitudes/:id/dictamenes",
    pathParams: z.object({ id: z.string().uuid() }),
    responses: { 200: z.array(DictamenPersistidoSchema) },
    summary: "All decisions for a credit request, oldest first (query)",
  },
  confirmDecision: {
    method: "POST",
    path: "/dictamenes/:id/confirmar",
    pathParams: z.object({ id: z.string().uuid() }),
    body: z.object({}),
    responses: {
      200: z.object({ ok: z.literal(true), estado: z.literal("EN_FIRME") }),
      400: ErrorSchema,
      404: ErrorSchema,
    },
    summary: "Explicit analyst confirmation, guardrail G4 (command)",
  },
  listDecisions: {
    method: "GET",
    path: "/dictamenes",
    responses: { 200: z.array(DictamenPersistidoSchema.extend({ nombre_empresa: z.string() })) },
    summary: "Recent decisions from portfolio (query)",
  },
  getDecision: {
    method: "GET",
    path: "/dictamenes/:id",
    pathParams: z.object({ id: z.string().uuid() }),
    responses: { 200: DictamenPersistidoSchema, 404: ErrorSchema },
    summary: "A decision by id (query)",
  },
  getMetrics: {
    method: "GET",
    path: "/metricas",
    responses: { 200: MetricasCarteraSchema },
    summary: "Aggregated portfolio metrics (query)",
  },
  getObservabilityEventsBySession: {
    method: "GET",
    path: "/observabilidad/:sessionId",
    pathParams: z.object({ sessionId: z.string() }),
    responses: { 200: z.array(EventoObservabilidadSchema) },
    summary: "Sequence of observability events for a session (query)",
  },
  cancelChat: {
    method: "POST",
    path: "/chat/cancelar/:sessionId",
    pathParams: z.object({ sessionId: z.string() }),
    body: z.object({}),
    responses: { 200: z.object({ ok: z.literal(true) }) },
    summary: "Aborts an analysis stream in progress (command, real cancellation via AbortSignal)",
  },
  getActiveAnalysis: {
    method: "GET",
    path: "/solicitudes/:id/analisis-activo",
    pathParams: z.object({ id: z.string().uuid() }),
    responses: { 200: z.object({ session_id: z.string().nullable() }) },
    summary: "Whether a streaming analysis is currently in progress for this request, so a client that reloaded mid-stream can reconnect instead of showing an idle start state (query, in-memory registry)",
  },
});

export type Contract = typeof contract;
