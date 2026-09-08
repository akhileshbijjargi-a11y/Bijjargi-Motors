import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { computeVehicleReconciliation, runVehicleReconciliation } from "./engine.js";
import { writeAuditLog } from "../../lib/audit.js";

export const vehicleReconciliationRouter = Router();
vehicleReconciliationRouter.use(requireAuth, requirePermission("vehicle_reconciliation:read"));

vehicleReconciliationRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { search, modelId, vehicleClass, status, locationId, result } = req.query as Record<string, string | undefined>;

    const where: Prisma.VehicleWhereInput = {
      modelId: modelId || undefined,
      vehicleClass: (vehicleClass as never) || undefined,
      status: status || undefined,
      locationId: locationId || undefined,
      OR: search
        ? [
            { vin: { contains: search, mode: "insensitive" } },
            { chassisNumber: { contains: search, mode: "insensitive" } },
          ]
        : undefined,
    };

    const [rows, total] = await Promise.all([
      prisma.vehicle.findMany({ where, include: { model: true, location: true }, orderBy: { updatedAt: "desc" }, skip: page.skip, take: page.take }),
      prisma.vehicle.count({ where }),
    ]);

    let items = rows.map((v) => ({ ...v, reconciliation: computeVehicleReconciliation(v) }));
    if (result) items = items.filter((v) => v.reconciliation.result === result);

    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

vehicleReconciliationRouter.post(
  "/run",
  requirePermission("vehicle_reconciliation:write"),
  asyncHandler(async (req, res) => {
    const summary = await runVehicleReconciliation(req.user!.id);
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "RUN_RECONCILIATION",
      entity: "Vehicle",
      newValue: summary,
    });
    res.json({ success: true, data: summary, message: "Vehicle reconciliation run completed" });
  }),
);
