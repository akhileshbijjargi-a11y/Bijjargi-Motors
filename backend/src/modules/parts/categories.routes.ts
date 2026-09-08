import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { getDefaultDealershipId } from "../../lib/dealership.js";
import { writeAuditLog } from "../../lib/audit.js";
import { Errors } from "../../lib/errors.js";

export const partCategoriesRouter = Router();
partCategoriesRouter.use(requireAuth);

partCategoriesRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (_req, res) => {
    const categories = await prisma.partCategory.findMany({ where: { active: true }, orderBy: { name: "asc" } });
    res.json({ success: true, data: categories });
  }),
);

const createSchema = z.object({ name: z.string().min(1), parentId: z.string().optional() });

partCategoriesRouter.post(
  "/",
  requirePermission("parts:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    if (input.parentId) {
      const parent = await prisma.partCategory.findUnique({ where: { id: input.parentId } });
      if (!parent) throw Errors.notFound("Parent category");
    }
    const dealershipId = await getDefaultDealershipId();
    const category = await prisma.partCategory.create({ data: { ...input, dealershipId } });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "PartCategory",
      entityId: category.id,
      newValue: category,
    });
    res.status(201).json({ success: true, data: category, message: "Category created" });
  }),
);
