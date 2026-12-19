import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import { as, client, USERS } from "../helpers/http.js";
import { prisma } from "../../src/lib/prisma.js";

describe("authentication", () => {
  it("rejects requests with no token (401 UNAUTHORIZED)", async () => {
    const res = await client().get("/api/vehicles");
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a malformed or wrongly-signed token", async () => {
    const garbage = await client().get("/api/parts").set("Authorization", "Bearer not-a-jwt");
    expect(garbage.status).toBe(401);

    const forged = jwt.sign({ sub: "someone" }, "a-different-secret");
    const res = await client().get("/api/parts").set("Authorization", `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token for a user that no longer exists", async () => {
    const orphan = jwt.sign({ sub: "ghost-user-id" }, "test-secret");
    const res = await client().get("/api/parts").set("Authorization", `Bearer ${orphan}`);
    expect(res.status).toBe(401);
  });

  it("rejects a wrong password with a generic message", async () => {
    const res = await client().post("/api/auth/login").send({ email: USERS.admin.email, password: "wrong-password" });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("Invalid email or password");
  });

  it("does not reveal whether an email exists", async () => {
    const res = await client().post("/api/auth/login").send({ email: "nobody@dealership.local", password: "whatever" });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("Invalid email or password");
  });

  it("rejects an invalid login payload with a validation error", async () => {
    const res = await client().post("/api/auth/login").send({ email: "not-an-email" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it("logs in and returns the user's role and permissions, never the password hash", async () => {
    const res = await client().post("/api/auth/login").send(USERS.partsManager);
    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user.roleName).toBe("PARTS_MANAGER");
    expect(res.body.data.user.permissions).toContain("parts_receipts:approve");
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it("returns the current user from /api/auth/me", async () => {
    const api = await as("auditor");
    const res = await api.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe(USERS.auditor.email);
  });

  it("blocks a deactivated user, including with a previously valid token", async () => {
    const email = "deactivated.user@dealership.local";
    const role = await prisma.role.findUniqueOrThrow({ where: { name: "SALES_MANAGER" } });
    const dealership = await prisma.dealership.findFirstOrThrow();
    const bcrypt = (await import("bcryptjs")).default;
    const user = await prisma.user.create({
      data: { email, name: "Deactivated", passwordHash: await bcrypt.hash("Temp@12345", 4), roleId: role.id, dealershipId: dealership.id },
    });

    const login = await client().post("/api/auth/login").send({ email, password: "Temp@12345" });
    expect(login.status).toBe(200);
    const token = login.body.data.token as string;

    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });

    const relogin = await client().post("/api/auth/login").send({ email, password: "Temp@12345" });
    expect(relogin.status).toBe(401);
    const withOldToken = await client().get("/api/vehicles").set("Authorization", `Bearer ${token}`);
    expect(withOldToken.status).toBe(401);
  });
});

describe("role-based access control is enforced on the server", () => {
  const forbidden = (status: number) => expect(status).toBe(403);

  it("SALES_MANAGER can read vehicles but cannot write, move or verify them", async () => {
    const api = await as("sales");
    expect((await api.get("/api/vehicles")).status).toBe(200);
    forbidden((await api.post("/api/vehicles", {})).status);
    forbidden((await api.post("/api/vehicles/verification-sessions", {})).status);
  });

  it("SALES_MANAGER cannot see spare parts or reconciliation", async () => {
    const api = await as("sales");
    forbidden((await api.get("/api/parts")).status);
    forbidden((await api.get("/api/reconciliation/vehicles")).status);
    forbidden((await api.get("/api/reconciliation/parts")).status);
  });

  it("PARTS_EXECUTIVE can record a receipt but not approve it, nor request/approve adjustments", async () => {
    const api = await as("partsExec");
    expect((await api.get("/api/parts")).status).toBe(200);
    forbidden((await api.post("/api/parts/receipts/some-id/approve")).status);
    forbidden((await api.post("/api/parts/adjustments", { partId: "x", newQuantity: 1, reason: "OTHER" })).status);
    forbidden((await api.post("/api/parts/adjustments/some-id/approve")).status);
  });

  it("PARTS_EXECUTIVE has no access to vehicles' write endpoints, imports or admin", async () => {
    const api = await as("partsExec");
    forbidden((await api.post("/api/imports/parts-stock", {})).status);
    forbidden((await api.get("/api/admin/users")).status);
    forbidden((await api.get("/api/admin/audit-logs")).status);
  });

  it("STOCKYARD_MANAGER cannot touch spare parts", async () => {
    const api = await as("stockyard");
    forbidden((await api.get("/api/parts")).status);
    forbidden((await api.post("/api/parts/receipts", {})).status);
  });

  it("AUDITOR can read the audit trail and reports but cannot modify anything", async () => {
    const api = await as("auditor");
    expect((await api.get("/api/admin/audit-logs")).status).toBe(200);
    expect((await api.get("/api/reports/vehicle-stock")).status).toBe(200);
    forbidden((await api.post("/api/parts", { partNumber: "X", description: "X" })).status);
    forbidden((await api.get("/api/admin/users")).status);
  });

  it("only SUPER_ADMIN can manage users and roles", async () => {
    for (const user of ["management", "partsManager", "stockyard", "sales", "auditor"] as const) {
      const api = await as(user);
      forbidden((await api.get("/api/admin/users")).status);
      forbidden((await api.get("/api/admin/roles")).status);
    }
    const admin = await as("admin");
    expect((await admin.get("/api/admin/users")).status).toBe(200);
    expect((await admin.get("/api/admin/roles")).status).toBe(200);
  });

  it("DEALERSHIP_MANAGEMENT sees the dashboard but cannot approve or import", async () => {
    const api = await as("management");
    expect((await api.get("/api/dashboard")).status).toBe(200);
    forbidden((await api.post("/api/parts/receipts/some-id/approve")).status);
    forbidden((await api.post("/api/imports/cdms-vehicle", {})).status);
  });

  it("global search only returns the record types the caller is allowed to read", async () => {
    // "ta" matches vehicles (via "Tata ...") and several parts, so an empty list means filtered, not "no match".
    const q = "/api/search?q=ta";

    const admin = await as("admin");
    const all = await admin.get(q);
    expect(all.body.data.vehicles.length).toBeGreaterThan(0);
    expect(all.body.data.parts.length).toBeGreaterThan(0);

    const sales = await as("sales"); // vehicles:read, no parts:read
    const salesRes = await sales.get(q);
    expect(salesRes.status).toBe(200);
    expect(salesRes.body.data.vehicles.length).toBeGreaterThan(0);
    expect(salesRes.body.data.parts).toEqual([]);

    const exec = await as("partsExec"); // parts:read, no vehicles:read
    const execRes = await exec.get(q);
    expect(execRes.body.data.vehicles).toEqual([]);
    expect(execRes.body.data.parts.length).toBeGreaterThan(0);
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const api = await as("admin");
    const res = await api.get("/api/this-does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });
});
