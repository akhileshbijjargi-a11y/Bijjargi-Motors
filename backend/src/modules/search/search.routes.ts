import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";

export const searchRouter = Router();
searchRouter.use(requireAuth);

searchRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = ((req.query.q as string | undefined) ?? "").trim();

    if (q.length < 2) {
      res.json({ success: true, data: { vehicles: [], parts: [] } });
      return;
    }

    const permissions = req.user!.permissions;

    const [vehicles, parts] = await Promise.all([
      permissions.includes("vehicles:read")
        ? prisma.vehicle.findMany({
            where: {
              OR: [
                { vin: { contains: q, mode: "insensitive" } },
                { chassisNumber: { contains: q, mode: "insensitive" } },
                { registrationNumber: { contains: q, mode: "insensitive" } },
                { engineNumber: { contains: q, mode: "insensitive" } },
                { model: { name: { contains: q, mode: "insensitive" } } },
              ],
            } satisfies Prisma.VehicleWhereInput,
            include: { model: true },
            take: 10,
          })
        : Promise.resolve([]),
      permissions.includes("parts:read")
        ? prisma.part.findMany({
            where: {
              active: true,
              OR: [
                { partNumber: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
                { binLocation: { contains: q, mode: "insensitive" } },
              ],
            } satisfies Prisma.PartWhereInput,
            take: 10,
          })
        : Promise.resolve([]),
    ]);

    res.json({
      success: true,
      data: {
        vehicles: vehicles.map((v) => ({
          id: v.id,
          vin: v.vin,
          chassisNumber: v.chassisNumber,
          registrationNumber: v.registrationNumber,
          model: v.model.name,
          status: v.status,
        })),
        parts: parts.map((p) => ({
          id: p.id,
          partNumber: p.partNumber,
          description: p.description,
          binLocation: p.binLocation,
          systemStock: p.systemStock,
        })),
      },
    });
  }),
);
