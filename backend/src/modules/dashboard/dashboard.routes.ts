import { Router } from "express";
import { subDays } from "date-fns";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { calculateAgeInDays } from "../../lib/ageing.js";
import { computeVehicleReconciliation, computePartReconciliation } from "../reconciliation/engine.js";

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requirePermission("dashboard:read"));

// Mirrors the private sets in reconciliation/engine.ts (not exported from
// there) so the summary tiles use the exact same notion of "physically
// present" / "present in CDMS" as the reconciliation engine itself.
const CDMS_GONE_STATUSES = new Set(["DELIVERED", "TRANSFERRED", "CANCELLED"]);
const PHYSICALLY_PRESENT = new Set(["FOUND", "FOUND_WRONG_LOCATION", "DAMAGED", "ON_HOLD"]);

const AGEING_THRESHOLD_DAYS = 180;

dashboardRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const thirtyDaysAgo = subDays(new Date(), 30);

    const [vehicles, parts, receivedAgg, issuedAgg] = await Promise.all([
      prisma.vehicle.findMany({ include: { model: true } }),
      prisma.part.findMany({ where: { active: true } }),
      prisma.partTransaction.aggregate({
        where: { type: "RECEIPT", occurredAt: { gte: thirtyDaysAgo } },
        _sum: { quantityIn: true },
      }),
      prisma.partTransaction.aggregate({
        where: { type: { in: ["RETAIL", "WORKSHOP_ISSUE"] }, occurredAt: { gte: thirtyDaysAgo } },
        _sum: { quantityOut: true },
      }),
    ]);

    // ---- Vehicles -----------------------------------------------------
    const physicalCount = vehicles.filter((v) => PHYSICALLY_PRESENT.has(v.physicalStatus)).length;
    const cdmsCount = vehicles.filter(
      (v) => v.cdmsMatchStatus === "MATCHED" && !(v.cdmsStatus && CDMS_GONE_STATUSES.has(v.cdmsStatus)),
    ).length;
    const pendingVerification = vehicles.filter((v) => v.physicalStatus === "UNVERIFIED").length;
    const ageingVehicles = vehicles.filter(
      (v) => v.dateReceived && calculateAgeInDays(v.dateReceived) > AGEING_THRESHOLD_DAYS,
    ).length;

    const vehicleOutcomes = vehicles.map((v) => ({ vehicle: v, outcome: computeVehicleReconciliation(v) }));
    const vehicleMismatches = vehicleOutcomes.filter(
      (v) => v.outcome.result !== "MATCH" && v.outcome.result !== "UNVERIFIED",
    ).length;

    const recentReconciliation = vehicleOutcomes
      .filter((v) => v.outcome.result !== "MATCH")
      .sort((a, b) => b.vehicle.updatedAt.getTime() - a.vehicle.updatedAt.getTime())
      .slice(0, 5)
      .map(({ vehicle, outcome }) => ({
        vin: vehicle.vin,
        model: [vehicle.model.name, vehicle.variant ?? vehicle.model.variant].filter(Boolean).join(" "),
        cdmsStatus: vehicle.cdmsStatus,
        physicalStatus: vehicle.physicalStatus,
        result: outcome.result,
        varianceReason: outcome.varianceReason,
      }));

    // ---- Spare parts ----------------------------------------------------
    const totalUnits = parts.reduce((sum, p) => sum + p.systemStock, 0);
    const lowStockCount = parts.filter((p) => p.systemStock <= p.reorderLevel).length;

    const partRows = await computePartReconciliation(parts);
    const partsMismatches = partRows.filter((r) => r.status === "SHORT" || r.status === "EXCESS").length;
    const partsVariance = partRows.reduce((sum, r) => {
      const physical = r.physicalQuantity ?? r.systemStock;
      return sum + (r.systemStock - physical);
    }, 0);

    res.json({
      success: true,
      data: {
        vehicles: {
          physical: physicalCount,
          cdms: cdmsCount,
          variance: physicalCount - cdmsCount,
          pendingVerification,
        },
        parts: {
          totalUnits,
          receivedLast30Days: receivedAgg._sum.quantityIn ?? 0,
          retailedIssuedLast30Days: issuedAgg._sum.quantityOut ?? 0,
          variance: partsVariance,
          lowStockCount,
        },
        alerts: {
          vehicleMismatches,
          partsMismatches,
          unverifiedVehicles: pendingVerification,
          lowStockParts: lowStockCount,
          ageingVehicles,
        },
        recentReconciliation,
      },
    });
  }),
);
