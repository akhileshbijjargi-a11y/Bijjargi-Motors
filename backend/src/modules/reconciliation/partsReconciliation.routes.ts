import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { computePartReconciliation } from "./engine.js";

export const partsReconciliationRouter = Router();
partsReconciliationRouter.use(requireAuth, requirePermission("parts_reconciliation:read"));

partsReconciliationRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { search, categoryId, status } = req.query as Record<string, string | undefined>;

    const where: Prisma.PartWhereInput = {
      active: true,
      categoryId: categoryId || undefined,
      OR: search
        ? [
            { partNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ]
        : undefined,
    };

    const [parts, total] = await Promise.all([
      prisma.part.findMany({ where, include: { category: true }, orderBy: { partNumber: "asc" }, skip: page.skip, take: page.take }),
      prisma.part.count({ where }),
    ]);

    let rows = await computePartReconciliation(parts);
    if (status) rows = rows.filter((r) => r.status === status);

    res.json({ success: true, data: paginated(rows, total, page) });
  }),
);
