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

export const issuesRouter = Router();
issuesRouter.use(requireAuth);

issuesRouter.get(
  "/",
  requirePermission("parts:read"),
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { type, partId, from, to } = req.query as Record<string, string | undefined>;
    const where: Prisma.PartIssueWhereInput = {
      type: (type as never) || undefined,
      partId: partId || undefined,
      date: from || to ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined } : undefined,
    };
    const [items, total] = await Promise.all([
      prisma.partIssue.findMany({ where, include: { part: true, issuedBy: { select: { name: true } } }, orderBy: { date: "desc" }, skip: page.skip, take: page.take }),
      prisma.partIssue.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const createSchema = z.object({
  issueNumber: z.string().optional(),
  type: z.enum(["RETAIL", "WORKSHOP_ISSUE", "TRANSFER", "WARRANTY", "DAMAGED"]),
  date: z.coerce.date(),
  partId: z.string().min(1),
  quantity: z.coerce.number().int().positive(),
  unitPrice: z.coerce.number().min(0).optional(),
  discount: z.coerce.number().min(0).optional(),
  tax: z.coerce.number().min(0).optional(),
  salesInvoiceNumber: z.string().optional(),
  customerName: z.string().optional(),
  customerReference: z.string().optional(),
  jobCardNumber: z.string().optional(),
  vehicleReference: z.string().optional(),
  technicianDept: z.string().optional(),
  remarks: z.string().optional(),
});

issuesRouter.post(
  "/",
  requirePermission("parts_issues:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const part = await prisma.part.findUnique({ where: { id: input.partId } });
    if (!part) throw Errors.notFound("Part");

    const total =
      input.unitPrice !== undefined
        ? input.unitPrice * input.quantity - (input.discount ?? 0) + (input.tax ?? 0)
        : undefined;

    const issue = await prisma.$transaction(async (tx) => {
      const created = await tx.partIssue.create({
        data: {
          issueNumber: input.issueNumber || generateReferenceNumber("ISS"),
          type: input.type,
          date: input.date,
          partId: input.partId,
          quantity: input.quantity,
          unitPrice: input.unitPrice,
          discount: input.discount,
          tax: input.tax,
          total,
          salesInvoiceNumber: input.salesInvoiceNumber,
          customerName: input.customerName,
          customerReference: input.customerReference,
          jobCardNumber: input.jobCardNumber,
          vehicleReference: input.vehicleReference,
          technicianDept: input.technicianDept,
          issuedById: req.user!.id,
          remarks: input.remarks,
        },
      });

      await postPartTransaction(tx, {
        partId: input.partId,
        type: input.type as PartTransactionType,
        quantity: -input.quantity,
        userId: req.user!.id,
        referenceType: "PartIssue",
        referenceId: created.id,
        referenceNumber: created.issueNumber,
        reason: input.type,
      });

      return created;
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "PartIssue",
      entityId: issue.id,
      newValue: issue,
    });

    res.status(201).json({ success: true, data: issue, message: "Issue recorded and inventory updated" });
  }),
);
