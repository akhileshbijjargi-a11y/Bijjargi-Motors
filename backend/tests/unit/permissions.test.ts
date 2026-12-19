import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ROLES, PERMISSIONS, type Permission } from "../../src/lib/permissions.js";
import { requirePermission } from "../../src/middleware/rbac.js";
import { AppError } from "../../src/lib/errors.js";

const has = (role: string, p: Permission) => DEFAULT_ROLES[role].permissions.includes(p);

describe("default role / permission matrix (PRD section 5)", () => {
  it("defines the seven PRD roles", () => {
    expect(Object.keys(DEFAULT_ROLES).sort()).toEqual(
      [
        "AUDITOR",
        "DEALERSHIP_MANAGEMENT",
        "PARTS_EXECUTIVE",
        "PARTS_MANAGER",
        "SALES_MANAGER",
        "STOCKYARD_MANAGER",
        "SUPER_ADMIN",
      ].sort(),
    );
  });

  it("only references permission keys that exist", () => {
    const known = new Set<string>(PERMISSIONS);
    for (const [role, def] of Object.entries(DEFAULT_ROLES)) {
      for (const p of def.permissions) expect(known.has(p), `${role} -> ${p}`).toBe(true);
    }
  });

  it("gives SUPER_ADMIN every permission", () => {
    expect([...DEFAULT_ROLES.SUPER_ADMIN.permissions].sort()).toEqual([...PERMISSIONS].sort());
  });

  it("separates entering stock transactions from approving them", () => {
    expect(has("PARTS_EXECUTIVE", "parts_receipts:write")).toBe(true);
    expect(has("PARTS_EXECUTIVE", "parts_receipts:approve")).toBe(false);
    expect(has("PARTS_EXECUTIVE", "parts_adjustments:approve")).toBe(false);
    expect(has("PARTS_EXECUTIVE", "parts_adjustments:write")).toBe(false);
    expect(has("PARTS_MANAGER", "parts_receipts:approve")).toBe(true);
    expect(has("PARTS_MANAGER", "parts_adjustments:approve")).toBe(true);
  });

  it.each(["DEALERSHIP_MANAGEMENT", "SALES_MANAGER", "AUDITOR"])("%s is strictly read-only", (role) => {
    const writes = DEFAULT_ROLES[role].permissions.filter((p) => /:(write|approve|move|verify|manage|users|roles|settings)$/.test(p));
    expect(writes).toEqual([]);
  });

  it("restricts audit-log access to AUDITOR and SUPER_ADMIN", () => {
    const withAudit = Object.keys(DEFAULT_ROLES).filter((r) => has(r, "admin:audit"));
    expect(withAudit.sort()).toEqual(["AUDITOR", "SUPER_ADMIN"]);
  });

  it("lets only STOCKYARD_MANAGER and SUPER_ADMIN move or verify vehicles", () => {
    for (const key of ["vehicles:move", "vehicles:verify", "stockyard:manage"] as const) {
      const roles = Object.keys(DEFAULT_ROLES).filter((r) => has(r, key));
      expect(roles.sort(), key).toEqual(["STOCKYARD_MANAGER", "SUPER_ADMIN"]);
    }
  });

  it("keeps user / role / settings administration to SUPER_ADMIN only", () => {
    for (const key of ["admin:users", "admin:roles", "admin:settings"] as const) {
      const roles = Object.keys(DEFAULT_ROLES).filter((r) => has(r, key));
      expect(roles, key).toEqual(["SUPER_ADMIN"]);
    }
  });
});

describe("requirePermission middleware", () => {
  function run(userPermissions: Permission[] | null, ...required: Permission[]) {
    const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
    const req = { user: userPermissions ? { permissions: userPermissions } : undefined } as unknown as Request;
    requirePermission(...required)(req, {} as Response, next);
    return next.mock.calls[0]?.[0] as AppError | undefined;
  }

  it("rejects an unauthenticated request with 401", () => {
    const err = run(null, "parts:read");
    expect(err).toBeInstanceOf(AppError);
    expect(err?.status).toBe(401);
  });

  it("rejects an authenticated user lacking the permission with 403", () => {
    const err = run(["parts:read"], "parts:write");
    expect(err?.status).toBe(403);
    expect(err?.code).toBe("FORBIDDEN");
  });

  it("allows a user holding the permission", () => {
    expect(run(["parts:write"], "parts:write")).toBeUndefined();
  });

  it("with several permissions listed, any one is enough", () => {
    expect(run(["reports:read"], "reports:export", "reports:read")).toBeUndefined();
    expect(run(["parts:read"], "reports:export", "reports:read")?.status).toBe(403);
  });
});
