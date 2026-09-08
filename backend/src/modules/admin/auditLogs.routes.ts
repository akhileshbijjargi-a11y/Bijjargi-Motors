import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import type { Prisma } from "@prisma/client";

export const auditLogsRouter = Router();
auditLogsRouter.use(requireAuth, requirePermission("admin:audit"));

auditLogsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { entity, entityId, userId, action, from, to } = req.query as Record<string, string | undefined>;

    const where: Prisma.AuditLogWhereInput = {
      entity: entity || undefined,
      entityId: entityId || undefined,
      userId: userId || undefined,
      action: action || undefined,
      createdAt:
        from || to
          ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined }
          : undefined,
    };

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { name: true, email: true } } },
        orderBy: { createdAt: "desc" },
        skip: page.skip,
        take: page.take,
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({ success: true, data: paginated(items, total, page) });
  }),
);
