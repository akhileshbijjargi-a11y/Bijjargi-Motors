import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma.js";
import { as, uid } from "../helpers/http.js";

type Api = Awaited<ReturnType<typeof as>>;

let admin: Api;
let locationId: string; // dedicated yard so verification scope contains only this test's vehicles
let otherLocationId: string;
let locationCode: string;

const HEADER = "VIN,Chassis Number,Model,Variant,Vehicle Type,Status,Received Date,Invoice Date,CDMS Location";

// Three unique VINs per run.
const vin = (n: number) => `${runId}V${n}`.toUpperCase();
const runId = uid("");

const vehicleByVin = (v: string) => prisma.vehicle.findUniqueOrThrow({ where: { vin: v }, include: { model: true } });
const reconciliationOf = async (v: string) => {
  const res = await admin.get(`/api/reconciliation/vehicles?search=${v}`);
  expect(res.status).toBe(200);
  return res.body.data.items[0]?.reconciliation as { result: string; varianceReason: string | null } | undefined;
};

beforeAll(async () => {
  admin = await as("admin");
  const dealership = await prisma.dealership.findFirstOrThrow();
  locationCode = `TESTYARD-${runId}`;
  const yard = await prisma.stockyardLocation.create({ data: { dealershipId: dealership.id, type: "STOCKYARD", code: locationCode, name: "Test yard" } });
  const other = await prisma.stockyardLocation.create({ data: { dealershipId: dealership.id, type: "STOCKYARD", code: `${locationCode}-B`, name: "Other yard" } });
  locationId = yard.id;
  otherLocationId = other.id;
});

describe("CDMS vehicle import (PRD sections 55-57)", () => {
  const goodRows = () => [
    `${vin(1)},CH-${vin(1)},Tata Nexon,XZ+,PV,IN_STOCK,2026-01-10,2026-01-05,${locationCode}`,
    `${vin(2)},CH-${vin(2)},Tata Harrier,XZ,PV,DELIVERED,2026-02-01,2026-01-25,${locationCode}`,
    `${vin(3)},CH-${vin(3)},Tata Prima,3530.K,CV,IN_STOCK,2026-03-01,2026-02-20,${locationCode}`,
  ];
  const fileContent = () =>
    [
      HEADER,
      ...goodRows(),
      `${vin(1)},CH-DUP,Tata Nexon,XZ+,PV,IN_STOCK,2026-01-10,2026-01-05,${locationCode}`, // duplicate VIN in file
      `${vin(4)},,Tata Nexon,XZ+,PV,IN_STOCK,2026-01-10,2026-01-05,${locationCode}`, // missing chassis
      `${vin(5)},CH-${vin(5)},Tata Nexon,XZ+,SUV,IN_STOCK,2026-01-10,2026-01-05,${locationCode}`, // bad vehicle type
    ].join("\n");

  let batchId: string;

  it("previews a file: classifies valid, duplicate and invalid rows without touching vehicles", async () => {
    const res = await admin.upload("/api/imports/cdms-vehicle", "cdms.csv", fileContent());
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: "VALIDATED", totalRows: 6, validRows: 3, duplicateRows: 1, errorRows: 2 });
    batchId = res.body.data.id;

    const statuses = (res.body.data.rows as { status: string; errorMessage: string | null }[]).map((r) => r.status);
    expect(statuses).toEqual(["VALID", "VALID", "VALID", "DUPLICATE", "ERROR", "ERROR"]);
    expect(res.body.data.rows[4].errorMessage).toMatch(/chassis/i);
    expect(res.body.data.rows[5].errorMessage).toMatch(/Vehicle Type/);

    expect(await prisma.vehicle.count({ where: { vin: { startsWith: runId.toUpperCase() } } })).toBe(0);
  });

  it("is idempotent: re-uploading the identical file returns the original batch and creates nothing new", async () => {
    const before = await prisma.importBatch.count();
    const res = await admin.upload("/api/imports/cdms-vehicle", "renamed-copy.csv", fileContent());
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(batchId);
    expect(res.body.message).toMatch(/already imported/i);
    expect(await prisma.importBatch.count()).toBe(before);
  });

  it("rejects a file missing required columns", async () => {
    const res = await admin.upload("/api/imports/cdms-vehicle", "bad.csv", "VIN,Model\nX1,Tata Nexon");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_COLUMNS");
  });

  it("requires a file", async () => {
    const res = await admin.post("/api/imports/cdms-vehicle", {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("FILE_REQUIRED");
  });

  it("confirming imports only the valid rows and flags them as present in CDMS", async () => {
    const res = await admin.post(`/api/imports/${batchId}/confirm`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ newRecords: 3, updatedRecords: 0 });

    for (const n of [1, 2, 3]) {
      const v = await vehicleByVin(vin(n));
      expect(v.cdmsMatchStatus).toBe("MATCHED");
      expect(v.locationId).toBe(locationId);
    }
    expect((await vehicleByVin(vin(2))).cdmsStatus).toBe("DELIVERED");
    expect((await vehicleByVin(vin(1))).model.name).toBe("Tata Nexon");

    // The invalid / duplicate rows were skipped.
    expect(await prisma.vehicle.findUnique({ where: { vin: vin(4) } })).toBeNull();
    expect(await prisma.vehicle.findUnique({ where: { vin: vin(5) } })).toBeNull();
  });

  it("a batch can be confirmed only once", async () => {
    const res = await admin.post(`/api/imports/${batchId}/confirm`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_STATUS");
    expect(await prisma.vehicle.count({ where: { vin: { startsWith: runId.toUpperCase() } } })).toBe(3);
  });

  it("imports the same VIN again as an update (no duplicate vehicle), preserving operational status", async () => {
    await prisma.vehicle.update({ where: { vin: vin(1) }, data: { status: "BOOKED" } });
    const csv = [HEADER, `${vin(1)},CH-${vin(1)},Tata Nexon,XZ+,PV,IN_STOCK,2026-01-10,2026-01-05,${locationCode}`, goodRows()[1], goodRows()[2]].join("\n") + "\n";
    const up = await admin.upload("/api/imports/cdms-vehicle", "cdms-second.csv", csv);
    expect(up.status).toBe(201);
    const confirm = await admin.post(`/api/imports/${up.body.data.id}/confirm`);
    expect(confirm.body.data).toMatchObject({ newRecords: 0, updatedRecords: 3 });

    expect(await prisma.vehicle.count({ where: { vin: vin(1) } })).toBe(1);
    expect((await vehicleByVin(vin(1))).status).toBe("BOOKED");
  });

  it("treats each import as a full extract: vehicles absent from the file become UNMATCHED", async () => {
    const outsider = await prisma.vehicle.findFirstOrThrow({ where: { vin: { not: { startsWith: runId.toUpperCase() } } } });
    expect((await vehicleByVin(vin(1))).cdmsMatchStatus).toBe("MATCHED");
    expect((await prisma.vehicle.findUniqueOrThrow({ where: { id: outsider.id } })).cdmsMatchStatus).toBe("UNMATCHED");
  });

  it("requires the imports:write permission", async () => {
    const sales = await as("sales");
    expect((await sales.upload("/api/imports/cdms-vehicle", "x.csv", fileContent())).status).toBe(403);
  });
});

describe("physical verification and CDMS reconciliation (PRD sections 12-15)", () => {
  let sessionId: string;

  it("a vehicle that was never physically verified reconciles as UNVERIFIED", async () => {
    expect((await reconciliationOf(vin(1)))?.result).toBe("UNVERIFIED");
  });

  it("starts a session scoped to one location and expects exactly that location's vehicles", async () => {
    const res = await admin.post("/api/vehicles/verification-sessions", { scopeLocationId: locationId });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ expectedCount: 3, pendingCount: 3 });
    sessionId = res.body.data.id;
  });

  it("scanning marks vehicles physically FOUND and updates the session counters", async () => {
    for (const n of [1, 2]) {
      const res = await admin.post(`/api/vehicles/verification-sessions/${sessionId}/scan`, { vin: vin(n), outcome: "FOUND" });
      expect(res.status).toBe(201);
    }
    expect((await vehicleByVin(vin(1))).physicalStatus).toBe("FOUND");

    const session = await admin.get(`/api/vehicles/verification-sessions/${sessionId}`);
    expect(session.status).toBe(200);
    expect(session.body.data).toMatchObject({ verifiedCount: 2, pendingCount: 1 });
  });

  it("an unrecognised VIN is recorded as an UNEXPECTED_VEHICLE, not silently dropped", async () => {
    const res = await admin.post(`/api/vehicles/verification-sessions/${sessionId}/scan`, { vin: `${vin(9)}-UNKNOWN`, outcome: "FOUND" });
    expect(res.status).toBe(201);
    expect(res.body.data.outcome).toBe("UNEXPECTED_VEHICLE");
    expect(res.body.data.vehicleId).toBeNull();
  });

  it("completing the session marks unscanned vehicles NOT_FOUND and runs reconciliation", async () => {
    const res = await admin.post(`/api/vehicles/verification-sessions/${sessionId}/complete`);
    expect(res.status).toBe(200);
    expect((await vehicleByVin(vin(3))).physicalStatus).toBe("NOT_FOUND");

    const session = await prisma.vehicleVerificationSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session).toMatchObject({ status: "COMPLETED", missingCount: 1, unexpectedCount: 1, pendingCount: 0 });
  });

  it("a completed session cannot be scanned into or completed again", async () => {
    const scan = await admin.post(`/api/vehicles/verification-sessions/${sessionId}/scan`, { vin: vin(1) });
    expect(scan.status).toBe(400);
    expect(scan.body.error.code).toBe("SESSION_COMPLETED");
    const again = await admin.post(`/api/vehicles/verification-sessions/${sessionId}/complete`);
    expect(again.status).toBe(400);
  });

  it("classifies each vehicle correctly across the three sources of truth", async () => {
    // vin1: found + CDMS in stock           -> MATCH
    // vin2: found + CDMS says DELIVERED     -> STATUS_MISMATCH
    // vin3: not found + CDMS says in stock  -> INVESTIGATE
    expect((await reconciliationOf(vin(1)))?.result).toBe("MATCH");
    expect((await reconciliationOf(vin(2)))?.result).toBe("STATUS_MISMATCH");
    expect((await reconciliationOf(vin(3)))?.result).toBe("INVESTIGATE");
  });

  it("opens an exception for each non-matching vehicle and none for the match", async () => {
    const open = async (v: string) =>
      prisma.exception.findMany({ where: { vehicle: { vin: v }, status: { in: ["OPEN", "UNDER_REVIEW"] } } });

    expect(await open(vin(1))).toHaveLength(0);
    expect((await open(vin(2))).map((e) => e.type)).toEqual(["VEHICLE_STATUS_MISMATCH"]);
    expect((await open(vin(3))).map((e) => e.type)).toEqual(["VEHICLE_MISSING"]);
  });

  it("re-running reconciliation does not duplicate open exceptions (idempotent)", async () => {
    for (let i = 0; i < 2; i++) expect((await admin.post("/api/reconciliation/vehicles/run")).status).toBe(200);
    expect(await prisma.exception.count({ where: { vehicle: { vin: vin(3) }, status: { in: ["OPEN", "UNDER_REVIEW"] } } })).toBe(1);
  });

  it("an exception auto-resolves once the underlying variance is gone", async () => {
    // The missing vehicle is found after all.
    await prisma.vehicle.update({ where: { vin: vin(3) }, data: { physicalStatus: "FOUND" } });
    const run = await admin.post("/api/reconciliation/vehicles/run");
    expect(run.body.data.autoResolved).toBeGreaterThanOrEqual(1);

    expect((await reconciliationOf(vin(3)))?.result).toBe("MATCH");
    expect(await prisma.exception.count({ where: { vehicle: { vin: vin(3) }, status: { in: ["OPEN", "UNDER_REVIEW"] } } })).toBe(0);
    expect(await prisma.exception.count({ where: { vehicle: { vin: vin(3) }, status: "RESOLVED" } })).toBe(1);
  });

  it("an exception can be worked by a user: assigned, then resolved with notes", async () => {
    const exception = await prisma.exception.findFirstOrThrow({ where: { vehicle: { vin: vin(2) }, status: "OPEN" } });
    const res = await admin.patch(`/api/reconciliation/exceptions/${exception.id}`, { status: "RESOLVED", resolutionNotes: "CDMS corrected by dealer principal" });
    expect(res.status).toBe(200);
    const after = await prisma.exception.findUniqueOrThrow({ where: { id: exception.id } });
    expect(after.status).toBe("RESOLVED");
    expect(after.resolvedAt).not.toBeNull();
    expect(after.resolutionNotes).toMatch(/CDMS corrected/);
  });
});

describe("vehicle movement (PRD section 40)", () => {
  it("moving a vehicle records a movement trail and updates its location", async () => {
    const v = await vehicleByVin(vin(1));
    const res = await admin.post(`/api/vehicles/${v.id}/movements`, { toLocationId: otherLocationId, reason: "Customer display" });
    expect(res.status).toBe(201);
    expect(res.body.data.fromLocationId).toBe(locationId);

    expect((await vehicleByVin(vin(1))).locationId).toBe(otherLocationId);
    const history = await admin.get(`/api/vehicles/${v.id}/movements`);
    expect(history.body.data).toHaveLength(1);
    expect(history.body.data[0].toLocation.id).toBe(otherLocationId);
  });

  it("rejects a move to a location that does not exist", async () => {
    const v = await vehicleByVin(vin(1));
    const res = await admin.post(`/api/vehicles/${v.id}/movements`, { toLocationId: "nope" });
    expect(res.status).toBe(404);
    expect((await vehicleByVin(vin(1))).locationId).toBe(otherLocationId);
  });

  it("only roles with vehicles:move may move a vehicle", async () => {
    const v = await vehicleByVin(vin(1));
    const sales = await as("sales");
    expect((await sales.post(`/api/vehicles/${v.id}/movements`, { toLocationId: locationId })).status).toBe(403);
  });
});

describe("parts stock import (PRD sections 55-57)", () => {
  const newPartNo = `IMP-NEW-${runId}`;
  let existingPartId: string;
  let existingPartNo: string;

  beforeAll(async () => {
    existingPartNo = `IMP-OLD-${runId}`;
    const part = await as("partsManager").then((m) => m.post("/api/parts", { partNumber: existingPartNo, description: "Existing", openingStock: 10 }));
    existingPartId = part.body.data.id;
  });

  const csv = () =>
    ["Part Number,Description,Quantity", `${newPartNo},Brand new part,25`, `${existingPartNo},Existing part,18`, `${newPartNo},Dup row,1`, `IMP-BAD-${runId},Bad qty,abc`].join("\n");

  it("previews with per-row validation, then confirm creates new parts and adjusts existing ones", async () => {
    const manager = await as("partsManager");
    const up = await manager.upload("/api/imports/parts-stock", "stock.csv", csv());
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ totalRows: 4, validRows: 2, duplicateRows: 1, errorRows: 1 });

    const confirm = await manager.post(`/api/imports/${up.body.data.id}/confirm`);
    expect(confirm.status).toBe(200);
    expect(confirm.body.data).toMatchObject({ newRecords: 1, updatedRecords: 1 });

    const created = await prisma.part.findUniqueOrThrow({ where: { partNumber: newPartNo } });
    expect(created.systemStock).toBe(25);
    const createdLedger = await prisma.partTransaction.findMany({ where: { partId: created.id } });
    expect(createdLedger.map((t) => t.type)).toEqual(["OPENING"]);

    const updated = await prisma.part.findUniqueOrThrow({ where: { id: existingPartId } });
    expect(updated.systemStock).toBe(18);
    const adj = (await prisma.partTransaction.findMany({ where: { partId: existingPartId }, orderBy: { occurredAt: "asc" } })).at(-1)!;
    expect(adj).toMatchObject({ type: "ADJUSTMENT", quantityIn: 8, balanceAfter: 18, reason: "DATA_CORRECTION" });
  });

  it("re-uploading the same stock file is detected and does not double-count", async () => {
    const manager = await as("partsManager");
    const again = await manager.upload("/api/imports/parts-stock", "stock-again.csv", csv());
    expect(again.status).toBe(200);
    expect(again.body.message).toMatch(/already imported/i);
    expect((await prisma.part.findUniqueOrThrow({ where: { partNumber: newPartNo } })).systemStock).toBe(25);
  });
});
