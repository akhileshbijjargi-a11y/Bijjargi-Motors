import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { writeAuditLog } from "../../lib/audit.js";

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get(
  "/",
  requirePermission("admin:settings"),
  asyncHandler(async (_req, res) => {
    const settings = await prisma.setting.findMany({ orderBy: { key: "asc" } });
    res.json({ success: true, data: settings });
  }),
);

const setSettingSchema = z.object({ value: z.unknown(), description: z.string().optional() });

settingsRouter.put(
  "/:key",
  requirePermission("admin:settings"),
  asyncHandler(async (req, res) => {
    const input = setSettingSchema.parse(req.body);
    const before = await prisma.setting.findUnique({ where: { key: req.params.key } });
    const setting = await prisma.setting.upsert({
      where: { key: req.params.key },
      create: { key: req.params.key, value: input.value as never, description: input.description },
      update: { value: input.value as never, description: input.description },
    });
    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "Setting",
      entityId: setting.key,
      oldValue: before,
      newValue: setting,
    });
    res.json({ success: true, data: setting, message: "Setting saved" });
  }),
);
