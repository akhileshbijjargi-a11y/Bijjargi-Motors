import type { NextFunction, Request, Response } from "express";
import { Errors } from "../lib/errors.js";
import type { Permission } from "../lib/permissions.js";

// Server-side authorization is enforced here on every protected route —
// the frontend hiding a button is a UX nicety, never the security boundary.
export function requirePermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(Errors.unauthorized());
    const has = permissions.some((p) => req.user!.permissions.includes(p));
    if (!has) return next(Errors.forbidden(`Requires permission: ${permissions.join(" or ")}`));
    next();
  };
}
