import { DomainError, NotFoundError, ValidationError, ConflictError } from "@server/kernel/errors.js";

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

type HttpErrorBody = { code: string; message: string };

export function toHttp(
  e: DomainError
):
  | { status: 404; body: HttpErrorBody }
  | { status: 422; body: HttpErrorBody }
  | { status: 409; body: HttpErrorBody }
  | { status: 400; body: HttpErrorBody }
  | { status: 500; body: HttpErrorBody } {
  if (e instanceof NotFoundError) return { status: 404, body: { code: e.code, message: e.message } };
  if (e instanceof ValidationError) return { status: 422, body: { code: e.code, message: e.message } };
  if (e instanceof ConflictError) return { status: 409, body: { code: e.code, message: e.message } };
  if (e.expose) return { status: 400, body: { code: e.code, message: e.message } };
  return { status: 500, body: { code: e.code, message: GENERIC_MESSAGE } };
}
