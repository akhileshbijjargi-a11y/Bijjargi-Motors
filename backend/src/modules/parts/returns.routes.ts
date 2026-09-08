import { Router } from "express";
import { z } from "zod";
import type { Prisma, PartTransactionType } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { generateReferenceNumber } from "../../lib/refNumber.js";
import { postPartTransaction } from "../../lib/ledger.js";

export const returnsRouter = Router();
returnsRouter.use(requireAuth);

const RETURN_TYPE_TO_TRANSACTION_TYPE: Record<string, PartTransactionType> = {
  CUSTOMER: "RETURN_CUSTOMER",
  WORKSHOP: "RETURN_WORKSHOP",
  SUPPLIER: "RETURN_SUPPLIER",
};

// Customer/workshop returns put stock back in; a supplier return sends it
// back out the door — PRD section 24.
const OUTBOUND_RETURN_TYPES = new Set(["SUPPLIER"]);

returnsRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { type, partId } = req.query as Record<string, string | undefined>;
    const where: Prisma.PartReturnWhereInput = { type: (type as never) || undefined, partId: partId || undefined };
    const [items, total] = await Promise.all([
      prisma.partReturn.findMany({ where, include: { part: true, receivedBy: { select: { name: true } } }, orderBy: { date: "desc" }, skip: page.skip, take: page.take }),
      prisma.partReturn.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const createSchema = z.object({
  returnNumber: z.string().optional(),
  type: z.enum(["CUSTOMER", "WORKSHOP", "SUPPLIER"]),
  date: z.coerce.date(),
  partId: z.string().min(1),
  quantity: z.coerce.number().int().positive(),
  originalReferenceId: z.string().optional(),
  reason: z.string().optional(),
  remarks: z.string().optional(),
});

returnsRouter.post(
  "/",
  requirePermission("parts_returns:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const part = await prisma.part.findUnique({ where: { id: input.partId } });
    if (!part) throw Errors.notFound("Part");

    const signedQuantity = OUTBOUND_RETURN_TYPES.has(input.type) ? -input.quantity : input.quantity;

    const partReturn = await prisma.$transaction(async (tx) => {
      const created = await tx.partReturn.create({
        data: {
          returnNumber: input.returnNumber || generateReferenceNumber("RET"),
          type: input.type,
          date: input.date,
          partId: input.partId,
          quantity: input.quantity,
          originalReferenceId: input.originalReferenceId,
          reason: input.reason,
          receivedById: req.user!.id,
          remarks: input.remarks,
        },
      });

      await postPartTransaction(tx, {
        partId: input.partId,
        type: RETURN_TYPE_TO_TRANSACTION_TYPE[input.type],
        quantity: signedQuantity,
        userId: req.user!.id,
        referenceType: "PartReturn",
        referenceId: created.id,
        referenceNumber: created.returnNumber,
        reason: input.reason,
      });

      return created;
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "PartReturn",
      entityId: partReturn.id,
      newValue: partReturn,
    });

    res.status(201).json({ success: true, data: partReturn, message: "Return recorded and inventory updated" });
  }),
);
