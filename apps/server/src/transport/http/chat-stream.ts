import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { createContext } from "@server/kernel/context.js";
import type { Container } from "@server/container.js";
import { PROMPT_VERSION, MODEL } from "@server/origination/adapter/credit-agent.js";
import { estimateTokensAndCost } from "@server/origination/adapter/observability-estimator.js";
import { registerActiveStream, unregisterActiveStream } from "./router.js";

export async function handleChatAnalyze(container: Container, req: Request, res: Response): Promise<void> {
  const { id_solicitud } = req.body as { id_solicitud: string };
  const session_id = randomUUID();

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Session-Id", session_id);
  res.flushHeaders();

  const abortController = new AbortController();
  registerActiveStream(session_id, id_solicitud, abortController);
  const ctx = createContext({ signal: abortController.signal });

  function send(event: string, data: unknown) {
    if (abortController.signal.aborted) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  send("sesion", { session_id, prompt_version: PROMPT_VERSION, modelo: MODEL });

  let lastStepAt = Date.now();
  try {
    const result = await container.analyzeSolicitud(ctx, {
      id_solicitud,
      session_id,
      onStep: (step) => {
        const now = Date.now();
        const elapsed = now - lastStepAt;
        lastStepAt = now;

        const isRealProviderCall = !step.herramienta.includes("(precalculado");
        const { tokens_entrada, tokens_salida, costo_estimado_usd } = isRealProviderCall
          ? estimateTokensAndCost(step.argumentos, step.resultado)
          : { tokens_entrada: 0, tokens_salida: 0, costo_estimado_usd: 0 };
        const latencia_ms = isRealProviderCall ? elapsed : 0;

        container.observabilityRepo.recordEvent(ctx, {
          session_id,
          id_solicitud,
          prompt_version: PROMPT_VERSION,
          modelo: MODEL,
          herramienta: step.herramienta,
          argumentos: step.argumentos,
          resultado: step.resultado,
          tokens_entrada,
          tokens_salida,
          latencia_ms,
          costo_estimado_usd,
        });
        send("paso_herramienta", { ...step, tokens_entrada, tokens_salida, latencia_ms, costo_estimado_usd });
      },
    });

    if (result.isErr()) {
      send("error", { mensaje: result.error.message });
    } else {
      send("dictamen_final", result.value.dictamen);
      send("fin", { estado: result.value.registro.estado, id_dictamen: result.value.registro.id_dictamen });
    }
  } catch (e) {
    send("error", { mensaje: (e as Error).message });
  } finally {
    unregisterActiveStream(session_id);
    res.end();
  }
}
