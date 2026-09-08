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
import { postPartTransaction } from "../../lib/ledger.js";

export const adjustmentsRouter = Router();
adjustmentsRouter.use(requireAuth);

const adjustmentInclude = { part: true, requestedBy: { select: { name: true } }, approvedBy: { select: { name: true } } };

adjustmentsRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { status, partId } = req.query as Record<string, string | undefined>;
    const where: Prisma.PartAdjustmentWhereInput = { status: (status as never) || undefined, partId: partId || undefined };
    const [items, total] = await Promise.all([
      prisma.partAdjustment.findMany({ where, include: adjustmentInclude, orderBy: { createdAt: "desc" }, skip: page.skip, take: page.take }),
      prisma.partAdjustment.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const REASONS = ["PHYSICAL_COUNT", "DAMAGE", "LOSS", "FOUND_STOCK", "DATA_CORRECTION", "SYSTEM_ERROR", "RETURN", "OTHER"] as const;

const createSchema = z.object({
  partId: z.string().min(1),
  newQuantity: z.coerce.number().int().min(0),
  reason: z.enum(REASONS),
  supportingReference: z.string().optional(),
});

// Requesting an adjustment never touches the ledger — approval does. This
// is the single choke point for section 27/56: every quantity change needs
// a reason and a second approver, and non-negative inventory is enforced
// by postPartTransaction at approval time.
adjustmentsRouter.post(
  "/",
  requirePermission("parts_adjustments:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const part = await prisma.part.findUnique({ where: { id: input.partId } });
    if (!part) throw Errors.notFound("Part");

    const adjustment = await prisma.partAdjustment.create({
      data: {
        partId: input.partId,
        previousQuantity: part.systemStock,
        newQuantity: input.newQuantity,
        difference: input.newQuantity - part.systemStock,
        reason: input.reason,
        supportingReference: input.supportingReference,
        requestedById: req.user!.id,
      },
      include: adjustmentInclude,
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "PartAdjustment",
      entityId: adjustment.id,
      newValue: adjustment,
      reason: input.reason,
    });

    res.status(201).json({ success: true, data: adjustment, message: "Adjustment requested and awaiting approval" });
  }),
);

adjustmentsRouter.post(
  "/:id/approve",
  requirePermission("parts_adjustments:approve"),
  asyncHandler(async (req, res) => {
    const adjustment = await prisma.partAdjustment.findUnique({ where: { id: req.params.id } });
    if (!adjustment) throw Errors.notFound("Adjustment");
    if (adjustment.status !== "PENDING") throw Errors.badRequest(`Adjustment is already ${adjustment.status.toLowerCase()}`, "INVALID_STATUS");
    if (adjustment.difference === 0) throw Errors.badRequest("Adjustment has no quantity difference to post", "ZERO_DIFFERENCE");

    await prisma.$transaction(async (tx) => {
      await postPartTransaction(tx, {
        partId: adjustment.partId,
        type: "ADJUSTMENT",
        quantity: adjustment.difference,
        userId: req.user!.id,
        referenceType: "PartAdjustment",
        referenceId: adjustment.id,
        reason: adjustment.reason,
      });
      await tx.partAdjustment.update({
        where: { id: adjustment.id },
        data: { status: "APPROVED", approvedById: req.user!.id, approvedAt: new Date() },
      });
    });

    const updated = await prisma.partAdjustment.findUniqueOrThrow({ where: { id: adjustment.id }, include: adjustmentInclude });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "APPROVE",
      entity: "PartAdjustment",
      entityId: adjustment.id,
      oldValue: { status: "PENDING" },
      newValue: { status: "APPROVED", difference: adjustment.difference },
      reason: adjustment.reason,
    });

    res.json({ success: true, data: updated, message: "Adjustment approved; inventory updated" });
  }),
);

adjustmentsRouter.post(
  "/:id/reject",
  requirePermission("parts_adjustments:approve"),
  asyncHandler(async (req, res) => {
    const adjustment = await prisma.partAdjustment.findUnique({ where: { id: req.params.id } });
    if (!adjustment) throw Errors.notFound("Adjustment");
    if (adjustment.status !== "PENDING") throw Errors.badRequest(`Adjustment is already ${adjustment.status.toLowerCase()}`, "INVALID_STATUS");

    const updated = await prisma.partAdjustment.update({
      where: { id: adjustment.id },
      data: { status: "REJECTED", approvedById: req.user!.id, approvedAt: new Date() },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "REJECT",
      entity: "PartAdjustment",
      entityId: adjustment.id,
    });

    res.json({ success: true, data: updated, message: "Adjustment rejected" });
  }),
);
