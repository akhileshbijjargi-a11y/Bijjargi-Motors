import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { AppError } from "../lib/errors.js";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    success: false,
    error: { code: "ROUTE_NOT_FOUND", message: `No route for ${req.method} ${req.path}` },
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
  }

  // Request-body / query validation failures are the client's fault, not a
  // server error — report them as 400 with a readable field-level message.
  if (err instanceof ZodError) {
    const message = err.issues
      .map((issue) => (issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
      .join("; ");
    return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR", message } });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({
        success: false,
        error: { code: "DUPLICATE", message: `A record with this ${(err.meta?.target as string[] | undefined)?.join(", ") ?? "value"} already exists` },
      });
    }
    if (err.code === "P2025") {
      return res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "Record could not be found" } });
    }
  }

  console.error(err);
  res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
}
