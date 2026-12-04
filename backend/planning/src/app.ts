import express from "express";
import type { ErrorRequestHandler, Router } from "express";
import { HttpError } from "./http-error.ts";

export function createApp(checkDatabase: () => PromiseLike<unknown>, api?: Router) {
  const app = express();
  app.disable("x-powered-by");
  app.disable("etag");

  app.get("/api/v1/health", (_request, response) => {
    response.set("Cache-Control", "no-store").json({ status: "ok" });
  });

  app.get("/api/v1/ready", async (_request, response) => {
    response.set("Cache-Control", "no-store");
    try {
      await checkDatabase();
      response.json({ status: "ready" });
    } catch {
      response.status(503).json({ status: "unavailable", code: "DATABASE_UNAVAILABLE" });
    }
  });

  if (api) app.use("/api/v1", express.json({ limit: "128kb" }), api);
  app.use((_request, response) => {
    response.status(404).json({ code: "NOT_FOUND", message: "Resource not found." });
  });

  const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof HttpError) {
      response.status(error.status).json({
        code: error.code, message: error.message, errors: error.errors, currentRevision: error.currentRevision,
      });
      return;
    }
    if (error && typeof error === "object" && "type" in error && error.type === "entity.parse.failed") {
      response.status(422).json({ code: "VALIDATION_ERROR", message: "Nội dung JSON không hợp lệ." });
      return;
    }
    if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") {
      response.status(413).json({ code: "PAYLOAD_TOO_LARGE", message: "Nội dung yêu cầu quá lớn." });
      return;
    }
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error(`Unhandled request error: ${errorName}`);
    response.status(500).json({ code: "INTERNAL_ERROR", message: "Không thể xử lý yêu cầu." });
  };
  app.use(handleError);

  return app;
}
