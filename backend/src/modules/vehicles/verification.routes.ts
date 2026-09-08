import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { getDescendantLocationIds } from "../../lib/locations.js";
import { getDefaultDealershipId } from "../../lib/dealership.js";
import { runVehicleReconciliation } from "../reconciliation/engine.js";

export const verificationRouter = Router();
verificationRouter.use(requireAuth);

async function expectedVehicleIds(scopeLocationId: string | null): Promise<string[]> {
  const where = scopeLocationId ? { locationId: { in: await getDescendantLocationIds(scopeLocationId) } } : {};
  const vehicles = await prisma.vehicle.findMany({ where, select: { id: true } });
  return vehicles.map((v) => v.id);
}

async function recomputeCounters(sessionId: string) {
  const session = await prisma.vehicleVerificationSession.findUniqueOrThrow({ where: { id: sessionId } });
  const expected = await expectedVehicleIds(session.scopeLocationId);
  const items = await prisma.vehicleVerificationItem.findMany({ where: { sessionId } });

  const scannedExpectedIds = new Set(items.filter((i) => i.vehicleId && expected.includes(i.vehicleId)).map((i) => i.vehicleId!));
  const unexpectedCount = items.filter((i) => i.outcome === "UNEXPECTED_VEHICLE").length;

  await prisma.vehicleVerificationSession.update({
    where: { id: sessionId },
    data: {
      expectedCount: expected.length,
      verifiedCount: scannedExpectedIds.size,
      unexpectedCount,
      pendingCount: Math.max(0, expected.length - scannedExpectedIds.size),
      missingCount: session.status === "COMPLETED" ? session.missingCount : 0,
    },
  });
}

verificationRouter.get(
  "/",
  requirePermission("vehicles:read"),
  asyncHandler(async (_req, res) => {
    const sessions = await prisma.vehicleVerificationSession.findMany({
      orderBy: { startedAt: "desc" },
      include: { scopeLocation: true, startedBy: { select: { name: true } } },
    });
    res.json({ success: true, data: sessions });
  }),
);

const startSchema = z.object({ scopeLocationId: z.string().optional() });

verificationRouter.post(
  "/",
  requirePermission("vehicles:verify"),
  asyncHandler(async (req, res) => {
    const input = startSchema.parse(req.body);
    const expected = await expectedVehicleIds(input.scopeLocationId ?? null);
    const dealershipId = await getDefaultDealershipId();

    const session = await prisma.vehicleVerificationSession.create({
      data: {
        dealershipId,
        scopeLocationId: input.scopeLocationId,
        startedById: req.user!.id,
        expectedCount: expected.length,
        pendingCount: expected.length,
      },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "START",
      entity: "VehicleVerificationSession",
      entityId: session.id,
      newValue: session,
    });

    res.status(201).json({ success: true, data: session, message: "Verification session started" });
  }),
);

verificationRouter.get(
  "/:id",
  requirePermission("vehicles:read"),
  asyncHandler(async (req, res) => {
    const session = await prisma.vehicleVerificationSession.findUnique({
      where: { id: req.params.id },
      include: {
        scopeLocation: true,
        startedBy: { select: { name: true } },
        items: { orderBy: { verifiedAt: "desc" }, include: { vehicle: { include: { model: true } }, location: true, verifiedBy: { select: { name: true } } } },
      },
    });
    if (!session) throw Errors.notFound("Verification session");

    const expected = await expectedVehicleIds(session.scopeLocationId);
    const scannedIds = new Set(session.items.filter((i) => i.vehicleId).map((i) => i.vehicleId!));
    const pendingVehicles = await prisma.vehicle.findMany({
      where: { id: { in: expected.filter((id) => !scannedIds.has(id)) } },
      include: { model: true, location: true },
    });

    res.json({ success: true, data: { ...session, pendingVehicles } });
  }),
);

const scanSchema = z.object({
  vin: z.string().min(1),
  outcome: z.enum(["FOUND", "FOUND_WRONG_LOCATION", "DAMAGED", "ON_HOLD"]).default("FOUND"),
  locationId: z.string().optional(),
  notes: z.string().optional(),
});

verificationRouter.post(
  "/:id/scan",
  requirePermission("vehicles:verify"),
  asyncHandler(async (req, res) => {
    const input = scanSchema.parse(req.body);
    const session = await prisma.vehicleVerificationSession.findUnique({ where: { id: req.params.id } });
    if (!session) throw Errors.notFound("Verification session");
    if (session.status === "COMPLETED") throw Errors.badRequest("This verification session has already been completed", "SESSION_COMPLETED");

    const vehicle = await prisma.vehicle.findUnique({ where: { vin: input.vin } });
    const outcome = vehicle ? input.outcome : "UNEXPECTED_VEHICLE";

    const item = await prisma.vehicleVerificationItem.create({
      data: {
        sessionId: session.id,
        vehicleId: vehicle?.id,
        scannedVin: input.vin,
        outcome,
        locationId: input.locationId,
        verifiedById: req.user!.id,
        notes: input.notes,
      },
    });

    if (vehicle) {
      await prisma.vehicle.update({
        where: { id: vehicle.id },
        data: {
          physicalStatus: outcome,
          lastVerifiedDate: new Date(),
          verifiedById: req.user!.id,
          verificationNotes: input.notes,
          locationId: input.locationId ?? vehicle.locationId,
        },
      });
    }

    await recomputeCounters(session.id);

    res.status(201).json({
      success: true,
      data: item,
      message: vehicle ? `Vehicle marked ${outcome}` : "Unrecognized VIN recorded as an unexpected vehicle",
    });
  }),
);

verificationRouter.post(
  "/:id/complete",
  requirePermission("vehicles:verify"),
  asyncHandler(async (req, res) => {
    const session = await prisma.vehicleVerificationSession.findUnique({ where: { id: req.params.id } });
    if (!session) throw Errors.notFound("Verification session");
    if (session.status === "COMPLETED") throw Errors.badRequest("This verification session has already been completed", "SESSION_COMPLETED");

    const expected = await expectedVehicleIds(session.scopeLocationId);
    const items = await prisma.vehicleVerificationItem.findMany({ where: { sessionId: session.id } });
    const scannedIds = new Set(items.filter((i) => i.vehicleId).map((i) => i.vehicleId!));
    const missingIds = expected.filter((id) => !scannedIds.has(id));

    await prisma.$transaction(async (tx) => {
      for (const vehicleId of missingIds) {
        await tx.vehicleVerificationItem.create({
          data: {
            sessionId: session.id,
            vehicleId,
            scannedVin: (await tx.vehicle.findUniqueOrThrow({ where: { id: vehicleId } })).vin,
            outcome: "NOT_FOUND",
            verifiedById: req.user!.id,
            notes: "Not scanned during verification session",
          },
        });
        await tx.vehicle.update({
          where: { id: vehicleId },
          data: { physicalStatus: "NOT_FOUND", lastVerifiedDate: new Date(), verifiedById: req.user!.id },
        });
      }

      await tx.vehicleVerificationSession.update({
        where: { id: session.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          missingCount: missingIds.length,
          pendingCount: 0,
        },
      });
    });

    const reconciliation = await runVehicleReconciliation(req.user!.id);

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "COMPLETE",
      entity: "VehicleVerificationSession",
      entityId: session.id,
      newValue: { missingCount: missingIds.length, reconciliation },
    });

    res.json({ success: true, data: { session, reconciliation }, message: "Verification completed and reconciliation generated" });
  }),
);
