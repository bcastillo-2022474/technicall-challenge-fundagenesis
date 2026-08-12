import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { DictamenSchema, FiltrosMetricasSchema } from "@origination/contract";
import type { Container } from "@server/container.js";
import { createContext } from "@server/kernel/context.js";
import { calculateIndicatorsIndependently } from "@server/origination/domain/calculate-indicators.js";

// Exposes the same use cases already mounted behind HTTP (see
// transport/http/router.ts) as MCP tools -- same contract, same guardrails,
// same neverthrow Results translated to MCP's { content, isError } shape at
// this one edge. The use cases themselves know nothing about MCP.
export function buildMcpServer(container: Container): McpServer {
  const server = new McpServer({ name: "origination-mcp", version: "1.0.0" });

  server.registerTool(
    "obtener_solicitud",
    {
      title: "Obtener solicitud",
      description: "Lectura de la solicitud de crédito completa por id_solicitud",
      inputSchema: { id_solicitud: z.string().uuid() },
    },
    async ({ id_solicitud }) => {
      const ctx = createContext();
      const result = container.getSolicitud(ctx, id_solicitud);
      if (result.isErr()) return errorContent(result.error.message);
      return jsonContent(result.value.solicitud);
    }
  );

  server.registerTool(
    "calcular_indicadores",
    {
      title: "Calcular indicadores",
      description: "Cálculo determinista en decimal exacto de los 5 indicadores financieros para una solicitud",
      inputSchema: { id_solicitud: z.string().uuid() },
    },
    async ({ id_solicitud }) => {
      const ctx = createContext();
      const found = container.getSolicitud(ctx, id_solicitud);
      if (found.isErr()) return errorContent(found.error.message);
      const indicadores = calculateIndicatorsIndependently(found.value.solicitud);
      return jsonContent(indicadores);
    }
  );

  server.registerTool(
    "buscar_politica",
    {
      title: "Buscar política",
      description: "Consulta semántica al corpus de políticas vigentes; devuelve fragmentos {id_politica, seccion, texto_literal}",
      inputSchema: { consulta: z.string(), top_k: z.number().int().min(1).max(20).optional() },
    },
    async ({ consulta, top_k }) => {
      const fragmentos = await container.policySearch.search(consulta, top_k ?? 5);
      return jsonContent(fragmentos);
    }
  );

  server.registerTool(
    "registrar_dictamen",
    {
      title: "Registrar dictamen",
      description: "Escritura transaccional e idempotente de un dictamen, con guardarraíles G1/G2/G4 aplicados",
      inputSchema: {
        id_solicitud: z.string().uuid(),
        dictamen: DictamenSchema,
        clave_idempotencia: z.string(),
        session_id: z.string(),
        prompt_version: z.string(),
        modelo: z.string(),
        tope_politica_aplicable: z.string().nullable(),
      },
    },
    async (input) => {
      const ctx = createContext();
      const result = container.registerDecision(ctx, input);
      if (result.isErr()) return errorContent(result.error.message);
      return jsonContent(result.value);
    }
  );

  server.registerTool(
    "metricas_cartera",
    {
      title: "Métricas de cartera",
      description: "Lectura agregada del portafolio de créditos para el panel de métricas",
      inputSchema: { filtros: FiltrosMetricasSchema.optional() },
    },
    async ({ filtros }) => {
      const ctx = createContext();
      const result = container.getMetricas(ctx, filtros ?? {});
      if (result.isErr()) return errorContent(result.error.message);
      return jsonContent(result.value);
    }
  );

  return server;
}

function jsonContent(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

function errorContent(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}
