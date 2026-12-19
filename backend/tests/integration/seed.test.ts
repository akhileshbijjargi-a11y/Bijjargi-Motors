import { describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { recomputeBalanceFromLedger } from "../../src/lib/ledger.js";
import { DEFAULT_ROLES } from "../../src/lib/permissions.js";
import { as } from "../helpers/http.js";

// Global setup runs prisma/seed.ts against an empty database, so these tests
// double as a check that the seed works from a clean install and satisfies the
// PRD's seed-data requirements (sections 67-69). Lower bounds only: other
// test files add their own records to the same database.
describe("seed data (PRD sections 67-69)", () => {
  it("creates the seven roles with their permissions", async () => {
    const roles = await prisma.role.findMany({ include: { permissions: true } });
    expect(roles.map((r) => r.name).sort()).toEqual(Object.keys(DEFAULT_ROLES).sort());
    for (const role of roles) expect(role.permissions.length).toBe(DEFAULT_ROLES[role.name].permissions.length);
  });

  it("creates one user per role", async () => {
    const users = await prisma.user.findMany({ include: { role: true } });
    expect(new Set(users.map((u) => u.role.name)).size).toBe(7);
  });

  it("creates 100+ vehicles across CV and PV models with stockyard locations", async () => {
    expect(await prisma.vehicle.count()).toBeGreaterThanOrEqual(100);
    expect(await prisma.vehicle.count({ where: { vehicleClass: "CV" } })).toBeGreaterThan(0);
    expect(await prisma.vehicle.count({ where: { vehicleClass: "PV" } })).toBeGreaterThan(0);
    expect(await prisma.stockyardLocation.count({ where: { type: "STOCKYARD" } })).toBeGreaterThan(0);
    expect(await prisma.stockyardLocation.count({ where: { type: "SLOT" } })).toBeGreaterThan(50);
  });

  it("includes every named PRD model line", async () => {
    const names = (await prisma.vehicleModel.findMany({ select: { name: true } })).map((m) => m.name.toLowerCase());
    for (const model of ["prima", "intra", "ultra", "ace", "nexon", "harrier", "safari", "punch", "tiago"]) {
      expect(names.some((n) => n.includes(model)), model).toBe(true);
    }
  });

  it("seeds vehicles in every reconciliation state so the screens have something to show", async () => {
    const types = new Set((await prisma.exception.findMany({ select: { type: true } })).map((e) => e.type));
    for (const t of ["VEHICLE_MISSING", "VEHICLE_UNEXPECTED", "VEHICLE_STATUS_MISMATCH", "VEHICLE_UNVERIFIED"]) {
      expect(types.has(t as never), t).toBe(true);
    }
  });

  it("creates 50+ parts in categories, with hundreds of ledger transactions", async () => {
    expect(await prisma.part.count()).toBeGreaterThanOrEqual(50);
    expect(await prisma.partCategory.count()).toBeGreaterThanOrEqual(10);
    expect(await prisma.partTransaction.count()).toBeGreaterThanOrEqual(200);
  });

  it("covers every transaction workflow: receipts, issues, returns, adjustments and counts", async () => {
    const types = new Set((await prisma.partTransaction.findMany({ select: { type: true }, distinct: ["type"] })).map((t) => t.type));
    for (const t of ["OPENING", "RECEIPT", "RETAIL", "WORKSHOP_ISSUE", "ADJUSTMENT"]) expect(types.has(t as never), t).toBe(true);
    expect(await prisma.partReturn.count()).toBeGreaterThan(0);
    expect(await prisma.partStockCount.count()).toBeGreaterThan(0);

    const adjustmentStatuses = new Set((await prisma.partAdjustment.findMany({ select: { status: true } })).map((a) => a.status));
    expect(adjustmentStatuses).toEqual(new Set(["PENDING", "APPROVED", "REJECTED"]));
  });

  it("leaves a ledger that is internally consistent for every part", async () => {
    const parts = await prisma.part.findMany({ select: { id: true, partNumber: true, systemStock: true } });
    for (const part of parts) {
      expect(await recomputeBalanceFromLedger(prisma, part.id), part.partNumber).toBe(part.systemStock);
    }
  });

  it("never seeds negative stock", async () => {
    // (Only seeded parts are checked: one ledger test deliberately drives a part negative.)
    const seeded = await prisma.part.count({ where: { partNumber: { not: { startsWith: "LED-" } }, systemStock: { lt: 0 } } });
    expect(seeded).toBe(0);
  });

  it("includes low-stock parts so the low-stock report and dashboard alert are populated", async () => {
    const api = await as("admin");
    const res = await api.get("/api/reports/low-stock");
    expect(res.status).toBe(200);

    // Ignore fixture parts that other test files create in the same database.
    const rows = (res.body.data as { partNumber: string; currentStock: number }[]).filter((r) => !/^(LED|LIFE|UNCOUNTED|IMP)-/.test(r.partNumber));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.some((r) => r.currentStock === 0)).toBe(true);
  });
});
