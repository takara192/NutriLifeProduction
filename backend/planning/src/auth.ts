import type { RequestHandler } from "express";
import { unauthorized } from "./http-error.ts";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string };
    }
  }
}

export const requireSession: RequestHandler = (request, _response, next) => {
  if (!request.auth || typeof request.auth.userId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(request.auth.userId)) {
    return next(unauthorized());
  }
  next();
};
