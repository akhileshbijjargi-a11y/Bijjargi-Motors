import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { generateReferenceNumber } from "../../lib/refNumber.js";
import { postPartTransaction } from "../../lib/ledger.js";

export const receiptsRouter = Router();
receiptsRouter.use(requireAuth);

const receiptInclude = { items: { include: { part: true } }, receivedBy: { select: { name: true } }, approvedBy: { select: { name: true } } };

receiptsRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { status } = req.query as Record<string, string | undefined>;
    const where = { status: (status as never) || undefined };
    const [items, total] = await Promise.all([
      prisma.partReceipt.findMany({ where, include: receiptInclude, orderBy: { createdAt: "desc" }, skip: page.skip, take: page.take }),
      prisma.partReceipt.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

receiptsRouter.get(
  "/:id",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const receipt = await prisma.partReceipt.findUnique({ where: { id: req.params.id }, include: receiptInclude });
    if (!receipt) throw Errors.notFound("Receipt");
    res.json({ success: true, data: receipt });
  }),
);

const itemSchema = z.object({
  partId: z.string().min(1),
  quantityOrdered: z.coerce.number().int().min(0).optional(),
  quantityReceived: z.coerce.number().int().min(0),
  damagedQuantity: z.coerce.number().int().min(0).default(0),
  shortQuantity: z.coerce.number().int().min(0).default(0),
  unitCost: z.coerce.number().min(0).default(0),
  batchNumber: z.string().optional(),
  remarks: z.string().optional(),
});

const createSchema = z.object({
  grnNumber: z.string().optional(),
  receiptDate: z.coerce.date(),
  supplier: z.string().default("Tata Motors"),
  tataMotorsInvoiceNumber: z.string().optional(),
  deliveryChallan: z.string().optional(),
  remarks: z.string().optional(),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

// Creating a receipt never touches the ledger — PRD section 20: "Inventory
// must not increase until the receipt is approved."
receiptsRouter.post(
  "/",
  requirePermission("parts_receipts:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);

    const parts = await prisma.part.findMany({ where: { id: { in: input.items.map((i) => i.partId) } } });
    if (parts.length !== new Set(input.items.map((i) => i.partId)).size) {
      throw Errors.badRequest("One or more parts could not be found", "UNKNOWN_PART");
    }

    const receipt = await prisma.partReceipt.create({
      data: {
        grnNumber: input.grnNumber || generateReferenceNumber("GRN"),
        receiptDate: input.receiptDate,
        supplier: input.supplier,
        tataMotorsInvoiceNumber: input.tataMotorsInvoiceNumber,
        deliveryChallan: input.deliveryChallan,
        remarks: input.remarks,
        receivedById: req.user!.id,
        status: "PENDING_APPROVAL",
        items: {
          create: input.items.map((item) => ({
            partId: item.partId,
            quantityOrdered: item.quantityOrdered,
            quantityReceived: item.quantityReceived,
            damagedQuantity: item.damagedQuantity,
            shortQuantity: item.shortQuantity,
            unitCost: item.unitCost,
            totalCost: item.unitCost * item.quantityReceived,
            batchNumber: item.batchNumber,
            remarks: item.remarks,
          })),
        },
      },
      include: receiptInclude,
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "PartReceipt",
      entityId: receipt.id,
      newValue: receipt,
    });

    res.status(201).json({ success: true, data: receipt, message: "Receipt recorded and awaiting approval" });
  }),
);

receiptsRouter.post(
  "/:id/approve",
  requirePermission("parts_receipts:approve"),
  asyncHandler(async (req, res) => {
    const receipt = await prisma.partReceipt.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!receipt) throw Errors.notFound("Receipt");
    if (receipt.status !== "PENDING_APPROVAL") {
      throw Errors.badRequest(`Receipt is already ${receipt.status.toLowerCase()}`, "INVALID_STATUS");
    }

    await prisma.$transaction(async (tx) => {
      for (const item of receipt.items) {
        if (item.quantityReceived > 0) {
          await postPartTransaction(tx, {
            partId: item.partId,
            type: "RECEIPT",
            quantity: item.quantityReceived,
            userId: req.user!.id,
            referenceType: "PartReceipt",
            referenceId: receipt.id,
            referenceNumber: receipt.grnNumber,
            reason: "GRN approved",
          });
        }
      }
      await tx.partReceipt.update({
        where: { id: receipt.id },
        data: { status: "APPROVED", approvedById: req.user!.id, approvedAt: new Date() },
      });
    });

    const updated = await prisma.partReceipt.findUniqueOrThrow({ where: { id: receipt.id }, include: receiptInclude });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "APPROVE",
      entity: "PartReceipt",
      entityId: receipt.id,
      oldValue: { status: "PENDING_APPROVAL" },
      newValue: { status: "APPROVED" },
    });

    res.json({ success: true, data: updated, message: "Receipt approved; inventory updated" });
  }),
);

receiptsRouter.post(
  "/:id/reject",
  requirePermission("parts_receipts:approve"),
  asyncHandler(async (req, res) => {
    const reason = z.object({ reason: z.string().min(1) }).parse(req.body).reason;
    const receipt = await prisma.partReceipt.findUnique({ where: { id: req.params.id } });
    if (!receipt) throw Errors.notFound("Receipt");
    if (receipt.status !== "PENDING_APPROVAL") {
      throw Errors.badRequest(`Receipt is already ${receipt.status.toLowerCase()}`, "INVALID_STATUS");
    }

    const updated = await prisma.partReceipt.update({
      where: { id: receipt.id },
      data: { status: "REJECTED", approvedById: req.user!.id, approvedAt: new Date(), remarks: reason },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "REJECT",
      entity: "PartReceipt",
      entityId: receipt.id,
      reason,
    });

    res.json({ success: true, data: updated, message: "Receipt rejected" });
  }),
);
