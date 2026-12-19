import { describe, expect, it } from "vitest";
import { computeVehicleReconciliation } from "../../src/modules/reconciliation/engine.js";

type Input = Parameters<typeof computeVehicleReconciliation>[0];

// Loosely typed overrides: the engine reads plain strings, and the tests
// deliberately use values like "DELIVERED" that are CDMS-side free text.
function vehicle(overrides: { [K in keyof Input]?: string | null }): Input {
  return {
    physicalStatus: "FOUND",
    cdmsStatus: "IN_STOCK",
    cdmsMatchStatus: "MATCHED",
    ...overrides,
  } as Input;
}

describe("computeVehicleReconciliation (PRD section 14)", () => {
  it("MATCH: found physically and present in CDMS as in stock", () => {
    const out = computeVehicleReconciliation(vehicle({}));
    expect(out.result).toBe("MATCH");
    expect(out.varianceReason).toBeNull();
  });

  it("INVESTIGATE: CDMS shows it in stock but it was not found physically", () => {
    const out = computeVehicleReconciliation(vehicle({ physicalStatus: "NOT_FOUND" }));
    expect(out.result).toBe("INVESTIGATE");
    expect(out.varianceReason).toMatch(/not found physically/i);
  });

  it("UNEXPECTED: physically present but missing from the latest CDMS import", () => {
    const out = computeVehicleReconciliation(vehicle({ cdmsMatchStatus: "UNMATCHED", cdmsStatus: null }));
    expect(out.result).toBe("UNEXPECTED");
  });

  it("UNEXPECTED: a PENDING CDMS match status is treated as not in CDMS", () => {
    const out = computeVehicleReconciliation(vehicle({ cdmsMatchStatus: "PENDING", cdmsStatus: null }));
    expect(out.result).toBe("UNEXPECTED");
  });

  it.each(["DELIVERED", "TRANSFERRED", "CANCELLED"])(
    "STATUS_MISMATCH: CDMS says %s but the vehicle is physically present",
    (cdmsStatus) => {
      const out = computeVehicleReconciliation(vehicle({ cdmsStatus }));
      expect(out.result).toBe("STATUS_MISMATCH");
      expect(out.varianceReason).toContain(cdmsStatus);
    },
  );

  it("UNVERIFIED: never physically verified, regardless of CDMS state", () => {
    for (const cdms of [
      { cdmsMatchStatus: "MATCHED", cdmsStatus: "IN_STOCK" },
      { cdmsMatchStatus: "UNMATCHED", cdmsStatus: null },
      { cdmsMatchStatus: "MATCHED", cdmsStatus: "DELIVERED" },
    ]) {
      expect(computeVehicleReconciliation(vehicle({ physicalStatus: "UNVERIFIED", ...cdms })).result).toBe("UNVERIFIED");
    }
  });

  it("MATCH (flagged): damaged / on-hold / wrong-location vehicles that CDMS also has still match, with a note", () => {
    for (const physicalStatus of ["DAMAGED", "ON_HOLD", "FOUND_WRONG_LOCATION"]) {
      const out = computeVehicleReconciliation(vehicle({ physicalStatus }));
      expect(out.result).toBe("MATCH");
      expect(out.varianceReason).toBeTruthy();
    }
  });

  it("NOT_FOUND + CDMS says delivered is not an exception worth raising as MISSING", () => {
    // The vehicle has legitimately left; CDMS and the physical count agree.
    const out = computeVehicleReconciliation(vehicle({ physicalStatus: "NOT_FOUND", cdmsStatus: "DELIVERED" }));
    expect(out.result).toBe("MATCH");
  });

  it("is a pure function: identical input gives identical output", () => {
    const input = vehicle({ physicalStatus: "NOT_FOUND" });
    expect(computeVehicleReconciliation(input)).toEqual(computeVehicleReconciliation({ ...input }));
  });
});
