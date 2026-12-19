import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { recomputeBalanceFromLedger } from "../../src/lib/ledger.js";
import { as, uid } from "../helpers/http.js";

type Api = Awaited<ReturnType<typeof as>>;

let manager: Api;
let exec: Api;
let admin: Api;

let categoryId: string;
let partA: { id: string; partNumber: string }; // opening stock 100
let partB: { id: string; partNumber: string }; // opening stock 50

const today = () => new Date().toISOString().slice(0, 10);
const stockOf = async (id: string) => (await prisma.part.findUniqueOrThrow({ where: { id } })).systemStock;
const ledgerOf = (partId: string) => prisma.partTransaction.findMany({ where: { partId }, orderBy: { occurredAt: "asc" } });

beforeAll(async () => {
  manager = await as("partsManager");
  exec = await as("partsExec");
  admin = await as("admin");

  const cat = await manager.post("/api/parts/categories", { name: uid("TESTCAT-") });
  expect(cat.status).toBe(201);
  categoryId = cat.body.data.id;

  const make = async (opening: number) => {
    const res = await manager.post("/api/parts", {
      partNumber: uid("LIFE-"),
      description: "Lifecycle test part",
      categoryId,
      openingStock: opening,
      unitCost: 100,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.systemStock).toBe(opening);
    return res.body.data as { id: string; partNumber: string };
  };
  partA = await make(100);
  partB = await make(50);
});

describe("goods receipt (GRN) approval gate — PRD section 20", () => {
  let receiptId: string;

  it("recording a receipt does NOT change inventory", async () => {
    const res = await exec.post("/api/parts/receipts", {
      receiptDate: today(),
      supplier: "Tata Motors",
      tataMotorsInvoiceNumber: uid("INV-"),
      items: [{ partId: partA.id, quantityOrdered: 40, quantityReceived: 40, unitCost: 100 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("PENDING_APPROVAL");
    receiptId = res.body.data.id;

    expect(await stockOf(partA.id)).toBe(100);
    expect(await ledgerOf(partA.id)).toHaveLength(1); // opening only
  });

  it("a parts executive cannot approve their own receipt", async () => {
    const res = await exec.post(`/api/parts/receipts/${receiptId}/approve`);
    expect(res.status).toBe(403);
    expect(await stockOf(partA.id)).toBe(100);
  });

  it("approval by a manager posts a RECEIPT ledger row and raises stock", async () => {
    const res = await manager.post(`/api/parts/receipts/${receiptId}/approve`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("APPROVED");

    expect(await stockOf(partA.id)).toBe(140);
    const last = (await ledgerOf(partA.id)).at(-1)!;
    expect(last).toMatchObject({ type: "RECEIPT", quantityIn: 40, quantityOut: 0, balanceAfter: 140 });
  });

  it("approving twice is rejected and does not double-post", async () => {
    const res = await manager.post(`/api/parts/receipts/${receiptId}/approve`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_STATUS");
    expect(await stockOf(partA.id)).toBe(140);
  });

  it("a rejected receipt never reaches the ledger", async () => {
    const created = await exec.post("/api/parts/receipts", {
      receiptDate: today(),
      items: [{ partId: partB.id, quantityReceived: 25, unitCost: 100 }],
    });
    expect(created.status).toBe(201);
    const rejected = await manager.post(`/api/parts/receipts/${created.body.data.id}/reject`, { reason: "Wrong consignment" });
    expect(rejected.status).toBe(200);
    expect(await stockOf(partB.id)).toBe(50);

    const approveAfterReject = await manager.post(`/api/parts/receipts/${created.body.data.id}/approve`);
    expect(approveAfterReject.status).toBe(400);
    expect(await stockOf(partB.id)).toBe(50);
  });

  it("requires at least one line item", async () => {
    const res = await exec.post("/api/parts/receipts", { receiptDate: today(), items: [] });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

describe("issues, returns and the negative-inventory guard", () => {
  it("a retail issue reduces stock and appears in the ledger", async () => {
    const res = await exec.post("/api/parts/issues", {
      type: "RETAIL",
      date: today(),
      partId: partA.id,
      quantity: 32,
      unitPrice: 150,
      customerName: "Test Customer",
    });
    expect(res.status).toBe(201);
    expect(await stockOf(partA.id)).toBe(108);
    expect((await ledgerOf(partA.id)).at(-1)).toMatchObject({ type: "RETAIL", quantityOut: 32, balanceAfter: 108 });
  });

  it("a workshop issue is recorded with its own transaction type", async () => {
    const res = await exec.post("/api/parts/issues", {
      type: "WORKSHOP_ISSUE",
      date: today(),
      partId: partB.id,
      quantity: 5,
      jobCardNumber: "JC-1001",
    });
    expect(res.status).toBe(201);
    expect(await stockOf(partB.id)).toBe(45);
    expect((await ledgerOf(partB.id)).at(-1)?.type).toBe("WORKSHOP_ISSUE");
  });

  it("refuses an issue larger than available stock (422) and leaves no trace", async () => {
    const before = (await ledgerOf(partA.id)).length;
    const res = await exec.post("/api/parts/issues", { type: "RETAIL", date: today(), partId: partA.id, quantity: 100000 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NEGATIVE_INVENTORY");

    expect(await stockOf(partA.id)).toBe(108);
    expect(await ledgerOf(partA.id)).toHaveLength(before);
    expect(await prisma.partIssue.count({ where: { partId: partA.id, quantity: 100000 } })).toBe(0);
  });

  it("rejects non-positive issue quantities", async () => {
    for (const quantity of [0, -3]) {
      const res = await exec.post("/api/parts/issues", { type: "RETAIL", date: today(), partId: partA.id, quantity });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
    expect(await stockOf(partA.id)).toBe(108);
  });

  it("a customer return increases stock; a supplier return decreases it", async () => {
    const customer = await exec.post("/api/parts/returns", { type: "CUSTOMER", date: today(), partId: partA.id, quantity: 2, reason: "Unused" });
    expect(customer.status).toBe(201);
    expect(await stockOf(partA.id)).toBe(110);
    expect((await ledgerOf(partA.id)).at(-1)).toMatchObject({ type: "RETURN_CUSTOMER", quantityIn: 2 });

    const supplier = await exec.post("/api/parts/returns", { type: "SUPPLIER", date: today(), partId: partA.id, quantity: 10, reason: "Defective" });
    expect(supplier.status).toBe(201);
    expect(await stockOf(partA.id)).toBe(100);
    expect((await ledgerOf(partA.id)).at(-1)).toMatchObject({ type: "RETURN_SUPPLIER", quantityOut: 10 });
  });
});

describe("stock adjustments — requested, then approved (PRD section 27)", () => {
  it("only roles with adjustment permission can request one", async () => {
    const res = await exec.post("/api/parts/adjustments", { partId: partA.id, newQuantity: 90, reason: "LOSS" });
    expect(res.status).toBe(403);
  });

  it("requires a valid reason", async () => {
    const res = await manager.post("/api/parts/adjustments", { partId: partA.id, newQuantity: 90, reason: "BECAUSE" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it("a requested adjustment leaves stock untouched until approved", async () => {
    const res = await manager.post("/api/parts/adjustments", { partId: partA.id, newQuantity: 92, reason: "DAMAGE", supportingReference: "DMG-77" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: "PENDING", previousQuantity: 100, newQuantity: 92, difference: -8 });
    expect(await stockOf(partA.id)).toBe(100);

    const approve = await manager.post(`/api/parts/adjustments/${res.body.data.id}/approve`);
    expect(approve.status).toBe(200);
    expect(await stockOf(partA.id)).toBe(92);
    expect((await ledgerOf(partA.id)).at(-1)).toMatchObject({ type: "ADJUSTMENT", quantityOut: 8, balanceAfter: 92, reason: "DAMAGE" });

    const again = await manager.post(`/api/parts/adjustments/${res.body.data.id}/approve`);
    expect(again.status).toBe(400);
    expect(await stockOf(partA.id)).toBe(92);
  });

  it("a rejected adjustment never changes stock and cannot be approved later", async () => {
    const res = await manager.post("/api/parts/adjustments", { partId: partB.id, newQuantity: 1, reason: "LOSS" });
    expect(res.status).toBe(201);
    const reject = await manager.post(`/api/parts/adjustments/${res.body.data.id}/reject`);
    expect(reject.status).toBe(200);
    expect(await stockOf(partB.id)).toBe(45);

    const approve = await manager.post(`/api/parts/adjustments/${res.body.data.id}/approve`);
    expect(approve.status).toBe(400);
    expect(await stockOf(partB.id)).toBe(45);
  });

  it("an adjustment to the current quantity has no difference to post", async () => {
    const res = await manager.post("/api/parts/adjustments", { partId: partB.id, newQuantity: 45, reason: "OTHER" });
    expect(res.status).toBe(201);
    const approve = await manager.post(`/api/parts/adjustments/${res.body.data.id}/approve`);
    expect(approve.status).toBe(400);
    expect(approve.body.error.code).toBe("ZERO_DIFFERENCE");
  });
});

describe("physical stock count and parts reconciliation (PRD sections 25-26)", () => {
  let countId: string;
  let itemFor: Record<string, string>; // partId -> count item id

  it("starting a count snapshots system quantities for the scoped parts only", async () => {
    const res = await exec.post("/api/parts/counts", { categoryScope: categoryId });
    expect(res.status).toBe(201);
    countId = res.body.data.id;

    const items = res.body.data.items as { id: string; partId: string; systemQuantity: number }[];
    expect(items).toHaveLength(2);
    itemFor = Object.fromEntries(items.map((i) => [i.partId, i.id]));
    expect(items.find((i) => i.partId === partA.id)?.systemQuantity).toBe(92);
    expect(items.find((i) => i.partId === partB.id)?.systemQuantity).toBe(45);
  });

  it("cannot be submitted while parts are still uncounted", async () => {
    const res = await exec.post(`/api/parts/counts/${countId}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INCOMPLETE_COUNT");
  });

  it("cannot be submitted with a variance that has no reason", async () => {
    expect((await exec.patch(`/api/parts/counts/${countId}/items/${itemFor[partA.id]}`, { physicalQuantity: 88 })).status).toBe(200);
    expect((await exec.patch(`/api/parts/counts/${countId}/items/${itemFor[partB.id]}`, { physicalQuantity: 45 })).status).toBe(200);

    const res = await exec.post(`/api/parts/counts/${countId}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_REASON");
  });

  it("records the variance as physical minus system", async () => {
    const res = await exec.patch(`/api/parts/counts/${countId}/items/${itemFor[partA.id]}`, { physicalQuantity: 88, reason: "Counting variance - shelf recount" });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ physicalQuantity: 88, systemQuantity: 92, difference: -4 });
  });

  it("reconciliation reports SHORT for the variance and MATCH for the clean part", async () => {
    // Submitting only creates PENDING adjustments; stock is not silently overwritten.
    const submit = await exec.post(`/api/parts/counts/${countId}/submit`);
    expect(submit.status).toBe(200);
    expect(await stockOf(partA.id)).toBe(92);

    const shortRes = await manager.get(`/api/reconciliation/parts?search=${partA.partNumber}`);
    expect(shortRes.status).toBe(200);
    expect(shortRes.body.data.items[0]).toMatchObject({ status: "SHORT", systemStock: 92, physicalQuantity: 88, difference: -4 });

    const matchRes = await manager.get(`/api/reconciliation/parts?search=${partB.partNumber}`);
    expect(matchRes.body.data.items[0]).toMatchObject({ status: "MATCH", difference: 0 });
  });

  it("submitting a count cannot be repeated", async () => {
    const res = await exec.post(`/api/parts/counts/${countId}/submit`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_STATUS");
  });

  it("approving the count's adjustment brings stock to the physical figure and clears the variance", async () => {
    const pending = await manager.get(`/api/parts/adjustments?status=PENDING`);
    expect(pending.status).toBe(200);
    const adj = (pending.body.data.items as { id: string; partId: string; difference: number }[]).find((a) => a.partId === partA.id);
    expect(adj, "a PENDING adjustment should exist for the short part").toBeTruthy();
    expect(adj!.difference).toBe(-4);

    expect((await manager.post(`/api/parts/adjustments/${adj!.id}/approve`)).status).toBe(200);
    expect(await stockOf(partA.id)).toBe(88);

    const after = await manager.get(`/api/reconciliation/parts?search=${partA.partNumber}`);
    expect(after.body.data.items[0]).toMatchObject({ status: "MATCH", systemStock: 88, physicalQuantity: 88 });
  });

  it("a part that has never been counted is NOT_COUNTED", async () => {
    const lone = await manager.post("/api/parts", { partNumber: uid("UNCOUNTED-"), description: "Never counted", openingStock: 3 });
    const res = await manager.get(`/api/reconciliation/parts?search=${lone.body.data.partNumber}`);
    expect(res.body.data.items[0]).toMatchObject({ status: "NOT_COUNTED", physicalQuantity: null, difference: null });
  });
});

describe("ledger integrity and audit trail across the whole lifecycle", () => {
  it("every part's cached stock equals its rebuilt ledger balance", async () => {
    for (const p of [partA, partB]) {
      expect(await recomputeBalanceFromLedger(prisma, p.id)).toBe(await stockOf(p.id));
    }
  });

  it("the ledger endpoint returns a part's history newest-first with running balances", async () => {
    const res = await manager.get(`/api/parts/${partA.id}/ledger?pageSize=100`);
    expect(res.status).toBe(200);
    const items = res.body.data.items as { type: string; balanceAfter: number }[];
    expect(items[0].balanceAfter).toBe(88);
    expect(items.at(-1)?.type).toBe("OPENING");
  });

  it("is append-only: transactions of an approved receipt are never edited or removed", async () => {
    const types = (await ledgerOf(partA.id)).map((t) => t.type);
    expect(types).toEqual(["OPENING", "RECEIPT", "RETAIL", "RETURN_CUSTOMER", "RETURN_SUPPLIER", "ADJUSTMENT", "ADJUSTMENT"]);
  });

  it("writes an audit entry for each approval", async () => {
    const approvals = await admin.get("/api/admin/audit-logs?action=APPROVE&pageSize=200");
    expect(approvals.status).toBe(200);
    const entities = new Set((approvals.body.data.items as { entity: string }[]).map((a) => a.entity));
    expect(entities.has("PartReceipt")).toBe(true);
    expect(entities.has("PartAdjustment")).toBe(true);
  });
});
