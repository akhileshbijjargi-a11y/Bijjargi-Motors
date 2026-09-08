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
import { calculateAgeInDays, ageingBucketFor } from "../../lib/ageing.js";
import { computeVehicleReconciliation } from "../reconciliation/engine.js";

export const vehiclesRouter = Router();
vehiclesRouter.use(requireAuth, requirePermission("vehicles:read"));

const detailInclude = {
  model: true,
  location: { include: { parent: { include: { parent: { include: { parent: true } } } } } },
  movements: { orderBy: { movedAt: "desc" as const }, take: 20, include: { fromLocation: true, toLocation: true, user: { select: { name: true } } } },
  verificationItems: { orderBy: { verifiedAt: "desc" as const }, take: 10, include: { verifiedBy: { select: { name: true } } } },
} satisfies Prisma.VehicleInclude;

function withComputed<T extends { dateReceived: Date | null; physicalStatus: string; cdmsStatus: string | null; cdmsMatchStatus: string }>(vehicle: T) {
  const ageInDays = vehicle.dateReceived ? calculateAgeInDays(vehicle.dateReceived) : null;
  return {
    ...vehicle,
    ageInDays,
    ageingBucket: ageInDays === null ? null : ageingBucketFor(ageInDays),
    reconciliation: computeVehicleReconciliation(vehicle as never),
  };
}

vehiclesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { search, status, vehicleClass, modelId, locationId, from, to, reconciliationResult } =
      req.query as Record<string, string | undefined>;

    const where: Prisma.VehicleWhereInput = {
      status: status || undefined,
      vehicleClass: (vehicleClass as never) || undefined,
      modelId: modelId || undefined,
      locationId: locationId || undefined,
      dateReceived: from || to ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined } : undefined,
      OR: search
        ? [
            { vin: { contains: search, mode: "insensitive" } },
            { chassisNumber: { contains: search, mode: "insensitive" } },
            { registrationNumber: { contains: search, mode: "insensitive" } },
            { engineNumber: { contains: search, mode: "insensitive" } },
            { model: { name: { contains: search, mode: "insensitive" } } },
          ]
        : undefined,
    };

    const [rows, total] = await Promise.all([
      prisma.vehicle.findMany({
        where,
        include: { model: true, location: true },
        orderBy: { createdAt: "desc" },
        skip: page.skip,
        take: page.take,
      }),
      prisma.vehicle.count({ where }),
    ]);

    let items = rows.map(withComputed);
    if (reconciliationResult) {
      items = items.filter((v) => v.reconciliation.result === reconciliationResult);
    }

    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

vehiclesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id }, include: detailInclude });
    if (!vehicle) throw Errors.notFound("Vehicle");
    res.json({ success: true, data: withComputed(vehicle) });
  }),
);

const createSchema = z.object({
  vin: z.string().min(1),
  chassisNumber: z.string().min(1),
  engineNumber: z.string().optional(),
  registrationNumber: z.string().optional(),
  modelId: z.string().min(1),
  variant: z.string().optional(),
  vehicleClass: z.enum(["CV", "PV"]),
  fuelType: z.string().optional(),
  transmission: z.string().optional(),
  colour: z.string().optional(),
  dateReceived: z.coerce.date().optional(),
  source: z.string().optional(),
  invoiceNumber: z.string().optional(),
  invoiceDate: z.coerce.date().optional(),
  locationId: z.string().optional(),
  status: z.string().default("IN_STOCK"),
  bookingStatus: z.string().optional(),
  deliveryStatus: z.string().optional(),
});

vehiclesRouter.post(
  "/",
  requirePermission("vehicles:write"),
  asyncHandler(async (req, res) => {
    const input = createSchema.parse(req.body);
    const model = await prisma.vehicleModel.findUnique({ where: { id: input.modelId } });
    if (!model) throw Errors.badRequest("Unknown vehicle model", "UNKNOWN_MODEL");

    const dealershipId = await getDefaultDealershipId();
    const vehicle = await prisma.vehicle.create({ data: { ...input, dealershipId } });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "CREATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      newValue: vehicle,
    });

    res.status(201).json({ success: true, data: vehicle, message: "Vehicle created successfully" });
  }),
);

const updateSchema = createSchema.partial().omit({ locationId: true });

vehiclesRouter.patch(
  "/:id",
  requirePermission("vehicles:write"),
  asyncHandler(async (req, res) => {
    const input = updateSchema.parse(req.body);
    const before = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!before) throw Errors.notFound("Vehicle");

    const vehicle = await prisma.vehicle.update({ where: { id: req.params.id }, data: input });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPDATE",
      entity: "Vehicle",
      entityId: vehicle.id,
      oldValue: before,
      newValue: vehicle,
      reason: (req.body as Record<string, unknown>).reason as string | undefined,
    });

    res.json({ success: true, data: vehicle, message: "Vehicle updated successfully" });
  }),
);
