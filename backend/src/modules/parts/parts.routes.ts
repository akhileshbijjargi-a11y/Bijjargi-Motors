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
import { getDefaultDealershipId } from "../../lib/dealership.js";
import { postPartTransaction } from "../../lib/ledger.js";

export const partsRouter = Router();
partsRouter.use(requireAuth, requirePermission("parts:read"));

partsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { search, categoryId, lowStock } = req.query as Record<string, string | undefined>;

    const where: Prisma.PartWhereInput = {
      active: true,
      categoryId: categoryId || undefined,
      OR: search
        ? [
            { partNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
            { binLocation: { contains: search, mode: "insensitive" } },
          ]
        : undefined,
    };

    const [rows, total] = await Promise.all([
      prisma.part.findMany({ where, include: { category: true }, orderBy: { partNumber: "asc" }, skip: page.skip, take: page.take }),
      prisma.part.count({ where }),
    ]);

    const items = rows.filter((p) => (lowStock === "true" ? p.systemStock <= p.reorderLevel : true));

    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

partsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const part = await prisma.part.findUnique({ where: { id: req.params.id }, include: { category: true } });
    if (!part) throw Errors.notFound("Part");
    res.json({ success: true, data: part });
  }),
);

partsRouter.get(
  "/:id/ledger",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const where = { partId: req.params.id };
    const [items, total] = await Promise.all([
      prisma.partTransaction.findMany({
        where,
        include: { user: { select: { name: true } } },
        orderBy: { occurredAt: "desc" },
        skip: page.skip,
        take: page.take,
      }),
      prisma.partTransaction.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

const createSchema = z.object({
  partNumber: z.string().min(1),
  description: z.string().min(1),
  categoryId: z.string().optional(),
  vehicleApplicability: z.string().optional(),
  unitOfMeasure: z.string().default("NOS"),
  tataMotorsPartNumber: z.string().optional(),
  minimumStock: z.coerce.number().int().min(0).default(0),
  maximumStock: z.coerce.number().int().min(0).optional(),
  reorderLevel: z.coerce.number().int().min(0).default(0),
  binLocation: z.string().optional(),
  unitCost: z.coerce.number().min(0).default(0),
  openingStock: z.coerce.number().int().min(0).default(0),
});

partsRouter.post(
  "/",
  requirePermission("parts:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const dealershipId = await getDefaultDealershipId();

    const part = await prisma.$transaction(async (tx) => {
      const created = await tx.part.create({
        data: {
          partNumber: input.partNumber,
          description: input.description,
          categoryId: input.categoryId,
          vehicleApplicability: input.vehicleApplicability,
          unitOfMeasure: input.unitOfMeasure,
          tataMotorsPartNumber: input.tataMotorsPartNumber,
          minimumStock: input.minimumStock,
          maximumStock: input.maximumStock,
          reorderLevel: input.reorderLevel,
          binLocation: input.binLocation,
          unitCost: input.unitCost,
          dealershipId,
          systemStock: 0,
        },
      });

      if (input.openingStock > 0) {
        await postPartTransaction(tx, {
          partId: created.id,
          type: "OPENING",
          quantity: input.openingStock,
          userId: req.user!.id,
          reason: "Opening stock on part creation",
        });
      }

      return tx.part.findUniqueOrThrow({ where: { id: created.id } });
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "Part",
      entityId: part.id,
      newValue: part,
    });

    res.status(201).json({ success: true, data: part, message: "Part created successfully" });
  }),
);

const updateSchema = createSchema
  .omit({ partNumber: true, openingStock: true })
  .partial();

partsRouter.patch(
  "/:id",
  requirePermission("parts:write"),
  asyncHandler(async (req, res) => {
    const input = updateSchema.parse(req.body);
    const before = await prisma.part.findUnique({ where: { id: req.params.id } });
    if (!before) throw Errors.notFound("Part");

    const part = await prisma.part.update({ where: { id: req.params.id }, data: input });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "Part",
      entityId: part.id,
      oldValue: before,
      newValue: part,
    });

    res.json({ success: true, data: part, message: "Part updated successfully" });
  }),
);
