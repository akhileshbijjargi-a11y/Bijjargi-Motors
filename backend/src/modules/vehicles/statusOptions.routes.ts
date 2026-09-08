import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { writeAuditLog } from "../../lib/audit.js";

export const vehicleStatusOptionsRouter = Router();
vehicleStatusOptionsRouter.use(requireAuth);

// PRD section 10: the twelve default statuses ship as system rows; a Super
// Admin can add further ones here without a code/schema change.
vehicleStatusOptionsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const options = await prisma.vehicleStatusOption.findMany({ where: { active: true }, orderBy: { label: "asc" } });
    res.json({ success: true, data: options });
  }),
);

const createSchema = z.object({ code: z.string().min(1), label: z.string().min(1) });

vehicleStatusOptionsRouter.post(
  "/",
  requirePermission("stockyard:manage", "admin:settings"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const option = await prisma.vehicleStatusOption.create({
      data: { code: input.code.toUpperCase().replace(/\s+/g, "_"), label: input.label, isSystem: false },
    });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "VehicleStatusOption",
      entityId: option.id,
      newValue: option,
    });
    res.status(201).json({ success: true, data: option, message: "Status option created" });
  }),
);
