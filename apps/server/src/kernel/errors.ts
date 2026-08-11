// DomainError is the ONE place this codebase uses classes (see architecture
// decision: functions/closures everywhere else). instanceof-checked at the
// transport edge (see transport/http/to-http.ts) to map to protocol status
// codes -- the domain layer never imports anything HTTP-specific.
export abstract class DomainError extends Error {
  abstract readonly code: string;
  /** Whether the message is safe to show a client or must be genericized. */
  abstract readonly expose: boolean;

  constructor(
    message: string,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends DomainError {
  readonly code = "NOT_FOUND";
  readonly expose = true;
}

export class ValidationError extends DomainError {
  readonly code = "VALIDATION_ERROR";
  readonly expose = true;
}

export class ConflictError extends DomainError {
  readonly code = "CONFLICT";
  readonly expose = true;
}

/** G1: citation not verifiable against corpus. */
export class UnverifiableCitationError extends DomainError {
  readonly code = "G1_CITA_NO_VERIFICABLE";
  readonly expose = true;
}

/** G2: decision indicators do not match deterministic calculation. */
export class IncoherentIndicatorsError extends DomainError {
  readonly code = "G2_INDICADORES_INCOHERENTES";
  readonly expose = true;
}

/** G3: database rejected the INSERT due to amount cap CHECK constraint. */
export class AmountCapExceededError extends DomainError {
  readonly code = "G3_TOPE_MONTO_EXCEDIDO";
  readonly expose = true;
}

export class InfraError extends DomainError {
  readonly code = "INFRA_ERROR";
  readonly expose = false;
}

export class AgentError extends DomainError {
  readonly code = "AGENTE_ERROR";
  readonly expose = false;
}

export type OriginationError =
  | NotFoundError
  | ValidationError
  | ConflictError
  | UnverifiableCitationError
  | IncoherentIndicatorsError
  | AmountCapExceededError
  | InfraError
  | AgentError;

/**
 * Re-wraps an error of the same concrete class with added context, chaining
 * the original as `cause`. Keeps the error's `code`/`expose` intact because
 * the constructor (new.target via the subclass) is reused.
 */
export function withContext<E extends DomainError>(error: E, context: string): E {
  const Ctor = error.constructor as new (message: string, cause?: Error) => E;
  return new Ctor(context, error);
}

/** Flattens an error's cause chain into a single human-readable string. */
export function formatErrorChain(error: Error): string {
  const parts: string[] = [];
  let current: Error | undefined = error;
  while (current) {
    parts.push(current.message);
    current = current.cause instanceof Error ? current.cause : undefined;
  }
  return parts.join(": ");
}
