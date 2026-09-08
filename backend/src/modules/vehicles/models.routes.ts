import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { getDefaultDealershipId } from "../../lib/dealership.js";
import { writeAuditLog } from "../../lib/audit.js";

export const vehicleModelsRouter = Router();
vehicleModelsRouter.use(requireAuth);

vehicleModelsRouter.get(
  "/",
  requirePermission("vehicles:read"),
  asyncHandler(async (_req, res) => {
    const models = await prisma.vehicleModel.findMany({ where: { active: true }, orderBy: { name: "asc" } });
    res.json({ success: true, data: models });
  }),
);

const createSchema = z.object({
  name: z.string().min(1),
  variant: z.string().optional(),
  vehicleClass: z.enum(["CV", "PV"]),
  fuelType: z.string().optional(),
});

vehicleModelsRouter.post(
  "/",
  requirePermission("vehicles:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const dealershipId = await getDefaultDealershipId();
    const model = await prisma.vehicleModel.create({ data: { ...input, dealershipId } });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "VehicleModel",
      entityId: model.id,
      newValue: model,
    });
    res.status(201).json({ success: true, data: model, message: "Vehicle model created" });
  }),
);
