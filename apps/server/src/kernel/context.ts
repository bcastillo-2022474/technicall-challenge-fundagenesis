export type Caller = { kind: "user"; id: string; role: string } | { kind: "system"; id: string };

export type TraceContext = {
  traceId: string;
  traceparent: string;
  tracestate?: string;
};

export type Context = {
  caller: Caller;
  trace?: TraceContext;
  signal?: AbortSignal;
};

export type PersistedContext = {
  caller: Caller;
  trace?: { traceparent: string; tracestate?: string };
};

export function toPersisted(ctx: Context): PersistedContext {
  const persisted: PersistedContext = { caller: ctx.caller };
  if (ctx.trace) {
    persisted.trace = { traceparent: ctx.trace.traceparent };
    if (ctx.trace.tracestate) persisted.trace.tracestate = ctx.trace.tracestate;
  }
  return persisted;
}

const SYSTEM_CALLER: Caller = { kind: "system", id: "origination-system" };

/** Builds a Context for a single request/tool-call at the transport edge. */
export function createContext(opts: { signal?: AbortSignal } = {}): Context {
  const traceId = crypto.randomUUID();
  return {
    caller: SYSTEM_CALLER,
    trace: {
      traceId,
      traceparent: `00-${traceId.replace(/-/g, "")}-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}-01`,
    },
    signal: opts.signal,
  };
}
