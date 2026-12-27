import { STATUS_CODES } from "node:http";
import type { ErrorRequestHandler, RequestHandler } from "express";

/** An error whose status, code and message are safe to send to the client. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Recognizes the errors of `express.json()`, such as malformed JSON. */
function fromBodyParser(error: unknown) {
  if (
    !(error instanceof Error) ||
    !("status" in error && "expose" in error) ||
    typeof error.status !== "number" ||
    error.expose !== true
  ) {
    return undefined;
  }

  const reason = STATUS_CODES[error.status] ?? "Bad Request";
  return new HttpError(
    error.status,
    reason.toUpperCase().replaceAll(" ", "_"),
    "type" in error && error.type === "entity.parse.failed"
      ? "Request body is not valid JSON"
      : reason,
  );
}

/** Recognizes the error of the router for a path such as `/employees/%zz`. */
function fromRouter(error: unknown) {
  return error instanceof URIError && "status" in error && error.status === 400
    ? new HttpError(400, "BAD_REQUEST", "URL is malformed")
    : undefined;
}

export const notFoundHandler: RequestHandler = () => {
  throw new HttpError(404, "NOT_FOUND", "Resource not found");
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  const httpError =
    error instanceof HttpError
      ? error
      : (fromBodyParser(error) ?? fromRouter(error));

  if (!httpError) {
    console.error("Unexpected error:", error);
  }

  // The response has already started, so only Express can close the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  const { status, code, message } =
    httpError ?? new HttpError(500, "INTERNAL_ERROR", "Internal server error");
  res.status(status).json({ error: { code, message } });
};
