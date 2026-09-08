import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";

export const movementsRouter = Router();
movementsRouter.use(requireAuth);

const createSchema = z.object({
  toLocationId: z.string().min(1),
  reason: z.string().optional(),
  remarks: z.string().optional(),
});

// Location changes always go through here (never a direct PATCH on
// /vehicles/:id) so every relocation leaves a VehicleMovement trail —
// PRD section 40.
movementsRouter.post(
  "/vehicles/:vehicleId/movements",
  requirePermission("vehicles:move"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.vehicleId } });
    if (!vehicle) throw Errors.notFound("Vehicle");

    const toLocation = await prisma.stockyardLocation.findUnique({ where: { id: input.toLocationId } });
    if (!toLocation) throw Errors.notFound("Destination location");

    const [movement] = await prisma.$transaction([
      prisma.vehicleMovement.create({
        data: {
          vehicleId: vehicle.id,
          fromLocationId: vehicle.locationId,
          toLocationId: input.toLocationId,
          userId: req.user!.id,
          reason: input.reason,
          remarks: input.remarks,
        },
        include: { fromLocation: true, toLocation: true },
      }),
      prisma.vehicle.update({ where: { id: vehicle.id }, data: { locationId: input.toLocationId } }),
    ]);

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "MOVE",
      entity: "Vehicle",
      entityId: vehicle.id,
      oldValue: { locationId: vehicle.locationId },
      newValue: { locationId: input.toLocationId },
      reason: input.reason,
    });

    res.status(201).json({ success: true, data: movement, message: "Vehicle moved successfully" });
  }),
);

movementsRouter.get(
  "/vehicles/:vehicleId/movements",
  requirePermission("vehicles:read"),
  asyncHandler(async (req, res) => {
    const movements = await prisma.vehicleMovement.findMany({
      where: { vehicleId: req.params.vehicleId },
      orderBy: { movedAt: "desc" },
      include: { fromLocation: true, toLocation: true, user: { select: { name: true } } },
    });
    res.json({ success: true, data: movements });
  }),
);
