import type { ErrorRequestHandler, RequestHandler } from "express";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res
    .status(404)
    .json({ error: { code: "NOT_FOUND", message: "Resource not found" } });
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  console.error("Unexpected error:", error);

  // The response has already started, so only Express can close the connection.
  if (res.headersSent) {
    next(error);
    return;
  }

  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
};
