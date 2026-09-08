import type { Vehicle, Part, PartStockCountItem, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

type Tx = PrismaClient | Prisma.TransactionClient;

// PRD section 14: statuses CDMS uses to mean "this vehicle has left the
// dealership's stock" — if CDMS says one of these but the vehicle is still
// physically present, that is a STATUS_MISMATCH, not a MATCH.
const CDMS_GONE_STATUSES = new Set(["DELIVERED", "TRANSFERRED", "CANCELLED"]);
const PHYSICALLY_PRESENT = new Set(["FOUND", "FOUND_WRONG_LOCATION", "DAMAGED", "ON_HOLD"]);

export type VehicleReconciliationResult =
  | "MATCH"
  | "INVESTIGATE"
  | "UNEXPECTED"
  | "STATUS_MISMATCH"
  | "UNVERIFIED";

export interface VehicleReconciliationOutcome {
  result: VehicleReconciliationResult;
  varianceReason: string | null;
}

// Pure function — the reconciliation engine never mutates source data
// (PRD section 58); it only ever produces a verdict for the caller to act on.
export function computeVehicleReconciliation(
  vehicle: Pick<Vehicle, "physicalStatus" | "cdmsStatus" | "cdmsMatchStatus">,
): VehicleReconciliationOutcome {
  if (vehicle.physicalStatus === "UNVERIFIED") {
    return { result: "UNVERIFIED", varianceReason: "Vehicle has not yet been physically verified" };
  }

  const presentInCdms = vehicle.cdmsMatchStatus === "MATCHED";
  const physicallyPresent = PHYSICALLY_PRESENT.has(vehicle.physicalStatus);
  const cdmsSaysGone = presentInCdms && !!vehicle.cdmsStatus && CDMS_GONE_STATUSES.has(vehicle.cdmsStatus);

  if (!presentInCdms && physicallyPresent) {
    return { result: "UNEXPECTED", varianceReason: "Physically present but not found in the latest CDMS import" };
  }
  if (presentInCdms && cdmsSaysGone && physicallyPresent) {
    return { result: "STATUS_MISMATCH", varianceReason: `CDMS shows "${vehicle.cdmsStatus}" but the vehicle is physically present` };
  }
  if (presentInCdms && !cdmsSaysGone && vehicle.physicalStatus === "NOT_FOUND") {
    return { result: "INVESTIGATE", varianceReason: "CDMS shows the vehicle in stock but it was not found physically" };
  }
  if (physicallyPresent && vehicle.physicalStatus !== "FOUND") {
    return { result: "MATCH", varianceReason: `Found, flagged as ${vehicle.physicalStatus.replace(/_/g, " ").toLowerCase()}` };
  }
  return { result: "MATCH", varianceReason: null };
}

const RESULT_TO_EXCEPTION_TYPE: Partial<Record<VehicleReconciliationResult, "VEHICLE_MISSING" | "VEHICLE_UNEXPECTED" | "VEHICLE_STATUS_MISMATCH" | "VEHICLE_UNVERIFIED">> = {
  INVESTIGATE: "VEHICLE_MISSING",
  UNEXPECTED: "VEHICLE_UNEXPECTED",
  STATUS_MISMATCH: "VEHICLE_STATUS_MISMATCH",
  UNVERIFIED: "VEHICLE_UNVERIFIED",
};

export interface RunVehicleReconciliationSummary {
  totalChecked: number;
  matchCount: number;
  exceptionCount: number;
  opened: number;
  autoResolved: number;
}

// Walks every active vehicle, computes its reconciliation verdict, and
// keeps the Exception table (the queue humans work from) in sync:
//  - a non-MATCH verdict opens (or refreshes) an exception
//  - a verdict that has returned to MATCH auto-resolves any exception that
//    was open purely because of a prior reconciliation run
export async function runVehicleReconciliation(runBy: string): Promise<RunVehicleReconciliationSummary> {
  const vehicles = await prisma.vehicle.findMany();
  let matchCount = 0;
  let opened = 0;
  let autoResolved = 0;

  for (const vehicle of vehicles) {
    const outcome = computeVehicleReconciliation(vehicle);

    const existing = await prisma.exception.findFirst({
      where: { vehicleId: vehicle.id, entityType: "VEHICLE", status: { in: ["OPEN", "UNDER_REVIEW"] } },
    });

    if (outcome.result === "MATCH") {
      matchCount++;
      if (existing) {
        await prisma.exception.update({
          where: { id: existing.id },
          data: {
            status: "RESOLVED",
            resolvedAt: new Date(),
            resolutionNotes: "Auto-resolved: vehicle now matches on reconciliation re-run",
          },
        });
        autoResolved++;
      }
      continue;
    }

    const type = RESULT_TO_EXCEPTION_TYPE[outcome.result]!;
    if (existing) {
      await prisma.exception.update({
        where: { id: existing.id },
        data: {
          type,
          cdmsValue: vehicle.cdmsStatus,
          physicalValue: vehicle.physicalStatus,
          description: outcome.varianceReason,
        },
      });
    } else {
      await prisma.exception.create({
        data: {
          type,
          entityType: "VEHICLE",
          vehicleId: vehicle.id,
          referenceLabel: vehicle.vin,
          cdmsValue: vehicle.cdmsStatus,
          physicalValue: vehicle.physicalStatus,
          description: outcome.varianceReason,
          assignedToId: runBy,
        },
      });
      opened++;
    }
  }

  return {
    totalChecked: vehicles.length,
    matchCount,
    exceptionCount: vehicles.length - matchCount,
    opened,
    autoResolved,
  };
}

export type PartReconciliationStatus = "MATCH" | "SHORT" | "EXCESS" | "NOT_COUNTED";

export interface PartReconciliationRow {
  part: Part;
  systemStock: number;
  physicalQuantity: number | null;
  difference: number | null;
  status: PartReconciliationStatus;
  lastCountedAt: Date | null;
}

// Compares the LIVE ledger balance against the most recent physical count
// entered for that part (across any stock-count session) — see PRD section
// 26. Using the live balance (not the count's system-quantity snapshot)
// means an approved adjustment immediately clears the exception.
export async function computePartReconciliation(parts: Part[]): Promise<PartReconciliationRow[]> {
  const latestItems = await prisma.partStockCountItem.findMany({
    where: { partId: { in: parts.map((p) => p.id) }, physicalQuantity: { not: null } },
    include: { count: true },
    orderBy: [{ count: { startedAt: "desc" } }],
  });

  const latestByPart = new Map<string, PartStockCountItem & { count: { startedAt: Date } }>();
  for (const item of latestItems) {
    if (!latestByPart.has(item.partId)) latestByPart.set(item.partId, item as never);
  }

  return parts.map((part) => {
    const latest = latestByPart.get(part.id);
    if (!latest || latest.physicalQuantity === null) {
      return { part, systemStock: part.systemStock, physicalQuantity: null, difference: null, status: "NOT_COUNTED", lastCountedAt: null };
    }
    // Convention matches PRD section 26: difference = physical - system, so
    // a shortage (physical count below system) reads as negative.
    const difference = latest.physicalQuantity - part.systemStock;
    const status: PartReconciliationStatus = difference === 0 ? "MATCH" : difference < 0 ? "SHORT" : "EXCESS";
    return {
      part,
      systemStock: part.systemStock,
      physicalQuantity: latest.physicalQuantity,
      difference,
      status,
      lastCountedAt: latest.count.startedAt,
    };
  });
}
