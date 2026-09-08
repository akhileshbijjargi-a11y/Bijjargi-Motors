import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { getDefaultDealershipId } from "../../lib/dealership.js";

export const locationsRouter = Router();
locationsRouter.use(requireAuth);

// Flat list; the frontend assembles the Stockyard -> Zone -> Row -> Slot
// tree client-side from parentId. Filter by `type` to populate pickers
// (e.g. only SLOT nodes when assigning a vehicle's physical location).
locationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const type = req.query.type as string | undefined;
    const locations = await prisma.stockyardLocation.findMany({
      where: { active: true, type: type as never },
      orderBy: [{ type: "asc" }, { code: "asc" }],
      include: { _count: { select: { vehicles: true } } },
    });
    res.json({ success: true, data: locations });
  }),
);

const createSchema = z.object({
  type: z.enum(["STOCKYARD", "ZONE", "ROW", "SLOT"]),
  code: z.string().min(1),
  name: z.string().optional(),
  parentId: z.string().optional(),
});

locationsRouter.post(
  "/",
  requirePermission("stockyard:manage"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const dealershipId = await getDefaultDealershipId();

    if (input.parentId) {
      const parent = await prisma.stockyardLocation.findUnique({ where: { id: input.parentId } });
      if (!parent) throw Errors.notFound("Parent location");
    }

    const location = await prisma.stockyardLocation.create({
      data: { ...input, dealershipId },
    });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "StockyardLocation",
      entityId: location.id,
      newValue: location,
    });
    res.status(201).json({ success: true, data: location, message: "Location created" });
  }),
);

const updateSchema = z.object({ name: z.string().optional(), active: z.boolean().optional() });

locationsRouter.patch(
  "/:id",
  requirePermission("stockyard:manage"),
  asyncHandler(async (req, res) => {
    const input = updateSchema.parse(req.body);
    const before = await prisma.stockyardLocation.findUnique({ where: { id: req.params.id } });
    if (!before) throw Errors.notFound("Location");
    const location = await prisma.stockyardLocation.update({ where: { id: req.params.id }, data: input });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "StockyardLocation",
      entityId: location.id,
      oldValue: before,
      newValue: location,
    });
    res.json({ success: true, data: location, message: "Location updated" });
  }),
);
