import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { parsePagination, paginated } from "../../lib/pagination.js";

export const exceptionsRouter = Router();
exceptionsRouter.use(requireAuth, requirePermission("vehicle_reconciliation:read", "parts_reconciliation:read"));

exceptionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { status, type, entityType, assignedToId } = req.query as Record<string, string | undefined>;

    const where: Prisma.ExceptionWhereInput = {
      status: (status as never) || undefined,
      type: (type as never) || undefined,
      entityType: (entityType as never) || undefined,
      assignedToId: assignedToId || undefined,
    };

    const [items, total] = await Promise.all([
      prisma.exception.findMany({
        where,
        include: {
          vehicle: { include: { model: true } },
          part: true,
          assignedTo: { select: { name: true } },
          resolvedBy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: page.skip,
        take: page.take,
      }),
      prisma.exception.count({ where }),
    ]);

    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const updateSchema = z.object({
  status: z.enum(["OPEN", "UNDER_REVIEW", "RESOLVED", "IGNORED", "APPROVED_ADJUSTMENT"]).optional(),
  assignedToId: z.string().optional(),
  resolutionNotes: z.string().optional(),
});

exceptionsRouter.patch(
  "/:id",
  requirePermission("vehicle_reconciliation:write", "parts_reconciliation:write"),
  asyncHandler(async (req, res) => {
    const input = updateSchema.parse(req.body);
    const before = await prisma.exception.findUnique({ where: { id: req.params.id } });
    if (!before) throw Errors.notFound("Exception");

    const isTerminal = input.status === "RESOLVED" || input.status === "IGNORED" || input.status === "APPROVED_ADJUSTMENT";

    const exception = await prisma.exception.update({
      where: { id: req.params.id },
      data: {
        status: input.status,
        assignedToId: input.assignedToId,
        resolutionNotes: input.resolutionNotes,
        resolvedAt: isTerminal ? new Date() : undefined,
        resolvedById: isTerminal ? req.user!.id : undefined,
      },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "Exception",
      entityId: exception.id,
      oldValue: before,
      newValue: exception,
      reason: input.resolutionNotes,
    });

    res.json({ success: true, data: exception, message: "Exception updated" });
  }),
);
