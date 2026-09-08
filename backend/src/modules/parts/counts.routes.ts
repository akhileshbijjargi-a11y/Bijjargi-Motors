import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { generateReferenceNumber } from "../../lib/refNumber.js";

export const countsRouter = Router();
countsRouter.use(requireAuth);

const countInclude = {
  items: { include: { part: true } },
  startedBy: { select: { name: true } },
} as const;

countsRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (_req, res) => {
    const counts = await prisma.partStockCount.findMany({ include: countInclude, orderBy: { startedAt: "desc" } });
    res.json({ success: true, data: counts });
  }),
);

countsRouter.get(
  "/:id",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const count = await prisma.partStockCount.findUnique({ where: { id: req.params.id }, include: countInclude });
    if (!count) throw Errors.notFound("Stock count");
    res.json({ success: true, data: count });
  }),
);

const startSchema = z.object({ categoryScope: z.string().optional(), rackScope: z.string().optional() });

// PRD section 25: the system quantity is snapshotted the moment the count
// starts, so counters compare against a fixed baseline even if transactions
// keep posting elsewhere while the count is underway.
countsRouter.post(
  "/",
  requirePermission("parts_counts:write"),
  asyncHandler(async (req, res) => {
    const input = startSchema.parse(req.body);
    const parts = await prisma.part.findMany({
      where: {
        active: true,
        categoryId: input.categoryScope || undefined,
        binLocation: input.rackScope || undefined,
      },
    });
    if (parts.length === 0) throw Errors.badRequest("No parts match the selected scope", "EMPTY_SCOPE");

    const count = await prisma.partStockCount.create({
      data: {
        countNumber: generateReferenceNumber("CNT"),
        categoryScope: input.categoryScope,
        rackScope: input.rackScope,
        startedById: req.user!.id,
        items: { create: parts.map((p) => ({ partId: p.id, systemQuantity: p.systemStock })) },
      },
      include: countInclude,
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "START",
      entity: "PartStockCount",
      entityId: count.id,
      newValue: { countNumber: count.countNumber, itemCount: parts.length },
    });

    res.status(201).json({ success: true, data: count, message: `Stock count started for ${parts.length} parts` });
  }),
);

const enterCountSchema = z.object({ physicalQuantity: z.coerce.number().int().min(0), reason: z.string().optional() });

countsRouter.patch(
  "/:id/items/:itemId",
  requirePermission("parts_counts:write"),
  asyncHandler(async (req, res) => {
    const input = enterCountSchema.parse(req.body);
    const count = await prisma.partStockCount.findUnique({ where: { id: req.params.id } });
    if (!count) throw Errors.notFound("Stock count");
    if (count.status !== "IN_PROGRESS") throw Errors.badRequest("This stock count is no longer in progress", "INVALID_STATUS");

    const item = await prisma.partStockCountItem.findUnique({ where: { id: req.params.itemId } });
    if (!item || item.countId !== count.id) throw Errors.notFound("Stock count item");

    const updated = await prisma.partStockCountItem.update({
      where: { id: item.id },
      data: {
        physicalQuantity: input.physicalQuantity,
        difference: input.physicalQuantity - item.systemQuantity,
        reason: input.reason,
      },
      include: { part: true },
    });

    res.json({ success: true, data: updated });
  }),
);

// Never silently overwrite system stock (PRD section 25): submitting a
// count only ever creates PENDING adjustments; the ledger is untouched
// until a manager approves each one via POST /api/parts/adjustments/:id/approve.
countsRouter.post(
  "/:id/submit",
  requirePermission("parts_counts:write"),
  asyncHandler(async (req, res) => {
    const count = await prisma.partStockCount.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!count) throw Errors.notFound("Stock count");
    if (count.status !== "IN_PROGRESS") throw Errors.badRequest("This stock count is no longer in progress", "INVALID_STATUS");

    const uncounted = count.items.filter((i) => i.physicalQuantity === null);
    if (uncounted.length > 0) {
      throw Errors.badRequest(`${uncounted.length} part(s) still have no physical quantity entered`, "INCOMPLETE_COUNT");
    }
    const missingReason = count.items.filter((i) => (i.difference ?? 0) !== 0 && !i.reason);
    if (missingReason.length > 0) {
      throw Errors.badRequest(`${missingReason.length} part(s) have a variance but no reason recorded`, "MISSING_REASON");
    }

    const createdAdjustmentIds: string[] = [];

    await prisma.$transaction(async (tx) => {
      for (const item of count.items) {
        if (!item.difference) continue;
        const part = await tx.part.findUniqueOrThrow({ where: { id: item.partId } });
        const adjustment = await tx.partAdjustment.create({
          data: {
            partId: item.partId,
            previousQuantity: part.systemStock,
            newQuantity: part.systemStock + item.difference,
            difference: item.difference,
            reason: "PHYSICAL_COUNT",
            supportingReference: count.countNumber,
            requestedById: req.user!.id,
          },
        });
        createdAdjustmentIds.push(adjustment.id);
        await tx.partStockCountItem.update({ where: { id: item.id }, data: { adjustmentId: adjustment.id } });
      }

      await tx.partStockCount.update({ where: { id: count.id }, data: { status: "SUBMITTED", completedAt: new Date() } });
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "SUBMIT",
      entity: "PartStockCount",
      entityId: count.id,
      newValue: { adjustmentsCreated: createdAdjustmentIds.length },
    });

    res.json({
      success: true,
      data: { adjustmentIds: createdAdjustmentIds },
      message: `Stock count submitted; ${createdAdjustmentIds.length} adjustment(s) await manager approval`,
    });
  }),
);
