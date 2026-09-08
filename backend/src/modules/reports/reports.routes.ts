import { Router } from "express";
import { isToday } from "date-fns";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { AGEING_BUCKETS, calculateAgeInDays, ageingBucketFor } from "../../lib/ageing.js";
import { sendCsv, sendXlsx, sendPdfTable, reportFileName } from "../../lib/export.js";
import { computeVehicleReconciliation, computePartReconciliation } from "../reconciliation/engine.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requirePermission("reports:read"));

// Statuses that count as "physically present" for the vehicle side of the
// management summary — mirrors PHYSICALLY_PRESENT in reconciliation/engine.ts.
const PHYSICALLY_PRESENT_STATUSES = ["FOUND", "FOUND_WRONG_LOCATION", "DAMAGED", "ON_HOLD"];

// -----------------------------------------------------------------------
// 1. GET /vehicle-stock
// -----------------------------------------------------------------------
reportsRouter.get(
  "/vehicle-stock",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const { search, modelId, vehicleClass, status, locationId, from, to } =
      req.query as Record<string, string | undefined>;

    const where: Prisma.VehicleWhereInput = {
      modelId: modelId || undefined,
      vehicleClass: (vehicleClass as never) || undefined,
      status: status || undefined,
      locationId: locationId || undefined,
      dateReceived: from || to ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined } : undefined,
      OR: search
        ? [
            { vin: { contains: search, mode: "insensitive" } },
            { chassisNumber: { contains: search, mode: "insensitive" } },
            { model: { name: { contains: search, mode: "insensitive" } } },
          ]
        : undefined,
    };

    const vehicles = await prisma.vehicle.findMany({
      where,
      include: { model: true, location: true },
      orderBy: { createdAt: "desc" },
    });

    const columns = [
      { header: "VIN", key: "vin" },
      { header: "Chassis Number", key: "chassisNumber" },
      { header: "Model", key: "model" },
      { header: "Variant", key: "variant" },
      { header: "CV/PV", key: "vehicleClass" },
      { header: "Date Received", key: "dateReceived" },
      { header: "Age (days)", key: "ageInDays" },
      { header: "Location", key: "location" },
      { header: "Status", key: "status" },
    ];

    const rows = vehicles.map((v) => ({
      vin: v.vin,
      chassisNumber: v.chassisNumber,
      model: v.model.name,
      variant: v.variant,
      vehicleClass: v.vehicleClass,
      dateReceived: v.dateReceived ? v.dateReceived.toISOString().slice(0, 10) : null,
      ageInDays: v.dateReceived ? calculateAgeInDays(v.dateReceived) : null,
      location: v.location?.name ?? v.location?.code ?? null,
      status: v.status,
    }));

    if (format === "csv") return sendCsv(res, reportFileName("Vehicle_Stock_Report", "csv"), columns, rows);
    if (format === "xlsx") return await sendXlsx(res, reportFileName("Vehicle_Stock_Report", "xlsx"), columns, rows);
    res.json({ success: true, data: rows });
  }),
);

// -----------------------------------------------------------------------
// 2. GET /vehicle-ageing
// -----------------------------------------------------------------------
reportsRouter.get(
  "/vehicle-ageing",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const vehicles = await prisma.vehicle.findMany({
      where: { dateReceived: { not: null } },
      include: { model: true, location: true },
      orderBy: { dateReceived: "asc" },
    });

    const detail = vehicles.map((v) => {
      const ageInDays = calculateAgeInDays(v.dateReceived!);
      return {
        vin: v.vin,
        model: v.model.name,
        ageInDays,
        bucket: ageingBucketFor(ageInDays),
        location: v.location?.name ?? v.location?.code ?? null,
        status: v.status,
      };
    });

    const summary = AGEING_BUCKETS.map((b) => ({
      bucket: b.label,
      count: detail.filter((d) => d.bucket === b.label).length,
    }));

    if (format === "pdf") {
      const pdfColumns = [
        { header: "Bucket", key: "bucket" },
        { header: "Count", key: "count" },
      ];
      return sendPdfTable(res, reportFileName("Vehicle_Ageing_Report", "pdf"), "Vehicle Ageing Report", pdfColumns, summary);
    }

    const detailColumns = [
      { header: "VIN", key: "vin" },
      { header: "Model", key: "model" },
      { header: "Age (days)", key: "ageInDays" },
      { header: "Bucket", key: "bucket" },
      { header: "Location", key: "location" },
      { header: "Status", key: "status" },
    ];

    if (format === "csv") return sendCsv(res, reportFileName("Vehicle_Ageing_Report", "csv"), detailColumns, detail);
    if (format === "xlsx") return await sendXlsx(res, reportFileName("Vehicle_Ageing_Report", "xlsx"), detailColumns, detail);

    res.json({ success: true, data: { summary, detail } });
  }),
);

// -----------------------------------------------------------------------
// 3. GET /physical-vs-cdms
// -----------------------------------------------------------------------
reportsRouter.get(
  "/physical-vs-cdms",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const { modelId, vehicleClass, locationId } = req.query as Record<string, string | undefined>;

    const where: Prisma.VehicleWhereInput = {
      modelId: modelId || undefined,
      vehicleClass: (vehicleClass as never) || undefined,
      locationId: locationId || undefined,
    };

    const vehicles = await prisma.vehicle.findMany({ where, include: { model: true } });

    const summary: Record<"MATCH" | "INVESTIGATE" | "UNEXPECTED" | "STATUS_MISMATCH" | "UNVERIFIED", number> = {
      MATCH: 0,
      INVESTIGATE: 0,
      UNEXPECTED: 0,
      STATUS_MISMATCH: 0,
      UNVERIFIED: 0,
    };

    const detail = vehicles.map((v) => {
      const outcome = computeVehicleReconciliation(v);
      summary[outcome.result]++;
      return {
        vin: v.vin,
        model: v.model.name,
        cdmsStatus: v.cdmsStatus,
        physicalStatus: v.physicalStatus,
        result: outcome.result,
        varianceReason: outcome.varianceReason,
      };
    });

    const columns = [
      { header: "VIN", key: "vin" },
      { header: "Model", key: "model" },
      { header: "CDMS Status", key: "cdmsStatus" },
      { header: "Physical Status", key: "physicalStatus" },
      { header: "Result", key: "result" },
      { header: "Variance Reason", key: "varianceReason" },
    ];

    if (format === "csv") return sendCsv(res, reportFileName("Physical_vs_CDMS_Report", "csv"), columns, detail);
    if (format === "xlsx") return await sendXlsx(res, reportFileName("Physical_vs_CDMS_Report", "xlsx"), columns, detail);

    res.json({ success: true, data: { summary, detail } });
  }),
);

// -----------------------------------------------------------------------
// 4. GET /parts-stock
// -----------------------------------------------------------------------
reportsRouter.get(
  "/parts-stock",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const { categoryId, search } = req.query as Record<string, string | undefined>;

    const where: Prisma.PartWhereInput = {
      active: true,
      categoryId: categoryId || undefined,
      OR: search
        ? [
            { partNumber: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ]
        : undefined,
    };

    const parts = await prisma.part.findMany({ where, orderBy: { partNumber: "asc" } });
    const reconciliation = await computePartReconciliation(parts);
    const physicalByPart = new Map(reconciliation.map((r) => [r.part.id, r.physicalQuantity]));

    const partIds = parts.map((p) => p.id);
    const transactions = await prisma.partTransaction.findMany({ where: { partId: { in: partIds } } });
    const txByPart = new Map<string, typeof transactions>();
    for (const tx of transactions) {
      const list = txByPart.get(tx.partId);
      if (list) list.push(tx);
      else txByPart.set(tx.partId, [tx]);
    }

    const rows = parts.map((part) => {
      const txs = txByPart.get(part.id) ?? [];
      const sum = (pred: (t: (typeof txs)[number]) => boolean, field: "quantityIn" | "quantityOut") =>
        txs.filter(pred).reduce((acc, t) => acc + t[field], 0);

      const opening = sum((t) => t.type === "OPENING", "quantityIn");
      const received = sum((t) => t.type === "RECEIPT", "quantityIn");
      const retail = sum((t) => t.type === "RETAIL", "quantityOut");
      const workshopIssue = sum((t) => t.type === "WORKSHOP_ISSUE", "quantityOut");
      const returnsIn = sum((t) => t.type === "RETURN_CUSTOMER" || t.type === "RETURN_WORKSHOP", "quantityIn");
      const returnsOut = sum((t) => t.type === "RETURN_SUPPLIER", "quantityOut");
      const returns = returnsIn - returnsOut;
      const adjustmentIn = sum((t) => t.type === "ADJUSTMENT", "quantityIn");
      const adjustmentOut = sum((t) => t.type === "ADJUSTMENT", "quantityOut");
      const adjustments = adjustmentIn - adjustmentOut;
      const closing = part.systemStock;
      const physical = physicalByPart.get(part.id) ?? null;
      const variance = physical === null ? null : physical - closing;

      return {
        partNumber: part.partNumber,
        description: part.description,
        opening,
        received,
        retail,
        workshopIssue,
        returns,
        adjustments,
        closing,
        physical,
        variance,
      };
    });

    const columns = [
      { header: "Part Number", key: "partNumber" },
      { header: "Description", key: "description" },
      { header: "Opening", key: "opening" },
      { header: "Received", key: "received" },
      { header: "Retail", key: "retail" },
      { header: "Workshop Issue", key: "workshopIssue" },
      { header: "Returns", key: "returns" },
      { header: "Adjustments", key: "adjustments" },
      { header: "Closing", key: "closing" },
      { header: "Physical", key: "physical" },
      { header: "Variance", key: "variance" },
    ];

    if (format === "csv") return sendCsv(res, reportFileName("Parts_Stock_Report", "csv"), columns, rows);
    if (format === "xlsx") return await sendXlsx(res, reportFileName("Parts_Stock_Report", "xlsx"), columns, rows);
    res.json({ success: true, data: rows });
  }),
);

// -----------------------------------------------------------------------
// 5. GET /parts-movement
// -----------------------------------------------------------------------
reportsRouter.get(
  "/parts-movement",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const { partId, categoryId, type, userId, from, to } = req.query as Record<string, string | undefined>;

    const where: Prisma.PartTransactionWhereInput = {
      partId: partId || undefined,
      type: (type as never) || undefined,
      userId: userId || undefined,
      part: categoryId ? { categoryId } : undefined,
      occurredAt: from || to ? { gte: from ? new Date(from) : undefined, lte: to ? new Date(to) : undefined } : undefined,
    };

    if (format === "json") {
      const page = parsePagination(req);
      const [items, total] = await Promise.all([
        prisma.partTransaction.findMany({
          where,
          include: { part: { select: { partNumber: true, description: true } }, user: { select: { name: true } } },
          orderBy: { occurredAt: "desc" },
          skip: page.skip,
          take: page.take,
        }),
        prisma.partTransaction.count({ where }),
      ]);
      res.json({ success: true, data: paginated(items, total, page) });
      return;
    }

    if (format !== "csv" && format !== "xlsx") throw Errors.badRequest("Unsupported format", "UNSUPPORTED_FORMAT");

    const EXPORT_CAP = 5000;
    const items = await prisma.partTransaction.findMany({
      where,
      include: { part: { select: { partNumber: true, description: true } }, user: { select: { name: true } } },
      orderBy: { occurredAt: "desc" },
      take: EXPORT_CAP + 1,
    });
    const truncated = items.length > EXPORT_CAP;
    const capped = truncated ? items.slice(0, EXPORT_CAP) : items;

    const columns = [
      { header: "Date", key: "occurredAt" },
      { header: "Part Number", key: "partNumber" },
      { header: "Description", key: "description" },
      { header: "Type", key: "type" },
      { header: "Quantity In", key: "quantityIn" },
      { header: "Quantity Out", key: "quantityOut" },
      { header: "Balance After", key: "balanceAfter" },
      { header: "Reference", key: "referenceNumber" },
      { header: "User", key: "user" },
      { header: "Remarks", key: "remarks" },
    ];

    const rows = capped.map((t) => ({
      occurredAt: t.occurredAt.toISOString(),
      partNumber: t.part.partNumber,
      description: t.part.description,
      type: t.type,
      quantityIn: t.quantityIn,
      quantityOut: t.quantityOut,
      balanceAfter: t.balanceAfter,
      referenceNumber: t.referenceNumber,
      user: t.user.name,
      remarks: t.remarks,
    }));

    // Surface the cap via a response header since a flat CSV/XLSX row
    // export has no place to carry a "truncated" flag inline.
    res.setHeader("X-Report-Truncated", String(truncated));

    if (format === "csv") return sendCsv(res, reportFileName("Parts_Movement_Report", "csv"), columns, rows);
    return await sendXlsx(res, reportFileName("Parts_Movement_Report", "xlsx"), columns, rows);
  }),
);

// -----------------------------------------------------------------------
// 6. GET /low-stock
// -----------------------------------------------------------------------
reportsRouter.get(
  "/low-stock",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const parts = await prisma.part.findMany({ where: { active: true }, orderBy: { partNumber: "asc" } });
    const lowStock = parts.filter((p) => p.systemStock <= p.reorderLevel);

    const columns = [
      { header: "Part Number", key: "partNumber" },
      { header: "Description", key: "description" },
      { header: "Current Stock", key: "currentStock" },
      { header: "Minimum Stock", key: "minimumStock" },
      { header: "Reorder Level", key: "reorderLevel" },
      { header: "Shortfall", key: "shortfall" },
    ];

    const rows = lowStock.map((p) => ({
      partNumber: p.partNumber,
      description: p.description,
      currentStock: p.systemStock,
      minimumStock: p.minimumStock,
      reorderLevel: p.reorderLevel,
      shortfall: Math.max(0, p.reorderLevel - p.systemStock),
    }));

    if (format === "csv") return sendCsv(res, reportFileName("Low_Stock_Report", "csv"), columns, rows);
    if (format === "xlsx") return await sendXlsx(res, reportFileName("Low_Stock_Report", "xlsx"), columns, rows);
    res.json({ success: true, data: rows });
  }),
);

// -----------------------------------------------------------------------
// 7. GET /management-summary
// -----------------------------------------------------------------------
reportsRouter.get(
  "/management-summary",
  asyncHandler(async (req, res) => {
    const format = (req.query.format as string | undefined) ?? "json";
    if (format !== "json" && !req.user!.permissions.includes("reports:export")) {
      throw Errors.forbidden("Requires permission: reports:export");
    }

    const [physicalStock, cdmsStock, allVerified, pendingVerification, activeParts, openExceptions] =
      await Promise.all([
        prisma.vehicle.count({ where: { physicalStatus: { in: PHYSICALLY_PRESENT_STATUSES as never } } }),
        prisma.vehicle.count({ where: { cdmsMatchStatus: "MATCHED" } }),
        prisma.vehicle.findMany({ where: { lastVerifiedDate: { not: null } }, select: { lastVerifiedDate: true } }),
        prisma.vehicle.count({ where: { physicalStatus: "UNVERIFIED" } }),
        prisma.part.findMany({ where: { active: true } }),
        prisma.exception.count({ where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } }),
      ]);

    const verifiedToday = allVerified.filter((v) => v.lastVerifiedDate && isToday(v.lastVerifiedDate)).length;

    const partReconciliation = await computePartReconciliation(activeParts);
    const partsSystemStock = activeParts.reduce((acc, p) => acc + p.systemStock, 0);
    const partsPhysicalStock = partReconciliation.reduce(
      (acc, r) => acc + (r.physicalQuantity ?? r.systemStock),
      0,
    );
    const lowStockCount = activeParts.filter((p) => p.systemStock <= p.reorderLevel).length;

    const data = {
      vehicles: {
        physicalStock,
        cdmsStock,
        variance: physicalStock - cdmsStock,
        verifiedToday,
        pendingVerification,
      },
      parts: {
        systemStock: partsSystemStock,
        physicalStock: partsPhysicalStock,
        variance: partsPhysicalStock - partsSystemStock,
        lowStockItems: lowStockCount,

        openExceptions,
      },
    };

    if (format === "pdf") {
      const columns = [
        { header: "Metric", key: "metric" },
        { header: "Value", key: "value" },
      ];
      const rows = [
        { metric: "Vehicles - Physical Stock", value: data.vehicles.physicalStock },
        { metric: "Vehicles - CDMS Stock", value: data.vehicles.cdmsStock },
        { metric: "Vehicles - Variance", value: data.vehicles.variance },
        { metric: "Vehicles - Verified Today", value: data.vehicles.verifiedToday },
        { metric: "Vehicles - Pending Verification", value: data.vehicles.pendingVerification },
        { metric: "Parts - System Stock", value: data.parts.systemStock },
        { metric: "Parts - Physical Stock", value: data.parts.physicalStock },
        { metric: "Parts - Variance", value: data.parts.variance },
        { metric: "Parts - Low Stock Items", value: data.parts.lowStockItems },
        { metric: "Parts - Open Exceptions", value: data.parts.openExceptions },
      ];
      return sendPdfTable(res, reportFileName("Management_Summary", "pdf"), "Dealership Inventory Summary", columns, rows);
    }

    res.json({ success: true, data });
  }),
);
