import type { Context } from "./context.js";

// Minimal in-process event hook -- NOT a broker/outbox/queue. A plain
// synchronous listener list, fired inside the same DB transaction as the
// write that triggered it (e.g. registerDecision). This project is
// single-process SQLite with no external consumers to notify, so an
// outbox table or pgmq would be pure overhead (see architecture decision
// in memory: "no outbox/broker").
export type DomainEvent<TPayload = unknown> = {
  type: string;
  payload: TPayload;
};

type Listener = (ctx: Context, event: DomainEvent) => void;

export function createEventBus() {
  const listeners: Listener[] = [];
  return {
    on(listener: Listener): void {
      listeners.push(listener);
    },
    emit(ctx: Context, event: DomainEvent): void {
      for (const listener of listeners) listener(ctx, event);
    },
  };
}

export type EventBus = ReturnType<typeof createEventBus>;
