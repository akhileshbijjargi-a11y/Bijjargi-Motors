import { Router } from "express";
import multer from "multer";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../middleware/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/rbac.js";
import { Errors } from "../../lib/errors.js";
import { writeAuditLog } from "../../lib/audit.js";
import { parsePagination, paginated } from "../../lib/pagination.js";
import { hashFile, parseTabularFile } from "../../lib/fileParsing.js";
import { getDefaultDealershipId } from "../../lib/dealership.js";
import { postPartTransaction } from "../../lib/ledger.js";
import { runVehicleReconciliation } from "../reconciliation/engine.js";
import {
  PARTS_REQUIRED_COLUMNS,
  VEHICLE_REQUIRED_COLUMNS,
  missingColumns,
  validateCdmsVehicleRow,
  validatePartsStockRow,
} from "./validators.js";

export const importsRouter = Router();
importsRouter.use(requireAuth, requirePermission("imports:write"));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

importsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const page = parsePagination(req);
    const { type } = req.query as Record<string, string | undefined>;
    const where = { type: (type as never) || undefined };
    const [items, total] = await Promise.all([
      prisma.importBatch.findMany({ where, include: { uploadedBy: { select: { name: true } } }, orderBy: { uploadedAt: "desc" }, skip: page.skip, take: page.take }),
      prisma.importBatch.count({ where }),
    ]);
    res.json({ success: true, data: paginated(items, total, page) });
  }),
);

importsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const batch = await prisma.importBatch.findUnique({
      where: { id: req.params.id },
      include: { uploadedBy: { select: { name: true } }, rows: { orderBy: { rowNumber: "asc" } } },
    });
    if (!batch) throw Errors.notFound("Import batch");
    res.json({ success: true, data: batch });
  }),
);

// PRD section 57: uploading the exact same file twice must not double-count
// — we hash the raw bytes and short-circuit on a repeat before any rows are
// created, returning the original batch instead.
async function findDuplicateBatch(type: "CDMS_VEHICLE" | "PARTS_STOCK", fileHash: string) {
  return prisma.importBatch.findUnique({ where: { type_fileHash: { type, fileHash } } });
}

importsRouter.post(
  "/cdms-vehicle",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw Errors.badRequest("A .csv or .xlsx file is required (field name: file)", "FILE_REQUIRED");

    const fileHash = hashFile(req.file.buffer);
    const duplicate = await findDuplicateBatch("CDMS_VEHICLE", fileHash);
    if (duplicate) {
      return res.json({
        success: true,
        data: duplicate,
        message: `This exact file was already imported as batch ${duplicate.id} on ${duplicate.uploadedAt.toISOString()}`,
      });
    }

    const rows = await parseTabularFile(req.file.buffer, req.file.originalname);
    const missing = missingColumns(rows, VEHICLE_REQUIRED_COLUMNS);
    if (missing.length > 0) {
      throw Errors.badRequest(`Missing required column(s): ${missing.join(", ")}`, "MISSING_COLUMNS");
    }

    const seenVins = new Set<string>();
    let validRows = 0;
    let errorRows = 0;
    let duplicateRows = 0;

    const rowData = rows.map((row, index) => {
      const validation = validateCdmsVehicleRow(row, seenVins);
      if (validation.status === "VALID") {
        seenVins.add(row["VIN"].trim());
        validRows++;
      } else if (validation.status === "DUPLICATE") {
        duplicateRows++;
      } else {
        errorRows++;
      }
      return { rowNumber: index + 2, rawData: row, status: validation.status, errorMessage: validation.errorMessage };
    });

    const batch = await prisma.importBatch.create({
      data: {
        type: "CDMS_VEHICLE",
        fileName: req.file.originalname,
        fileHash,
        uploadedById: req.user!.id,
        status: "VALIDATED",
        totalRows: rows.length,
        validRows,
        errorRows,
        duplicateRows,
        rows: { create: rowData },
      },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPLOAD",
      entity: "ImportBatch",
      entityId: batch.id,
      newValue: { type: "CDMS_VEHICLE", totalRows: rows.length, validRows, errorRows, duplicateRows },
    });

    res.status(201).json({ success: true, data: batch, message: "File validated. Review the preview, then confirm to import." });
  }),
);

importsRouter.post(
  "/parts-stock",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw Errors.badRequest("A .csv or .xlsx file is required (field name: file)", "FILE_REQUIRED");

    const fileHash = hashFile(req.file.buffer);
    const duplicate = await findDuplicateBatch("PARTS_STOCK", fileHash);
    if (duplicate) {
      return res.json({
        success: true,
        data: duplicate,
        message: `This exact file was already imported as batch ${duplicate.id} on ${duplicate.uploadedAt.toISOString()}`,
      });
    }

    const rows = await parseTabularFile(req.file.buffer, req.file.originalname);
    const missing = missingColumns(rows, PARTS_REQUIRED_COLUMNS);
    if (missing.length > 0) {
      throw Errors.badRequest(`Missing required column(s): ${missing.join(", ")}`, "MISSING_COLUMNS");
    }

    const seenPartNumbers = new Set<string>();
    let validRows = 0;
    let errorRows = 0;
    let duplicateRows = 0;

    const rowData = rows.map((row, index) => {
      const validation = validatePartsStockRow(row, seenPartNumbers);
      if (validation.status === "VALID") {
        seenPartNumbers.add(row["Part Number"].trim());
        validRows++;
      } else if (validation.status === "DUPLICATE") {
        duplicateRows++;
      } else {
        errorRows++;
      }
      return { rowNumber: index + 2, rawData: row, status: validation.status, errorMessage: validation.errorMessage };
    });

    const batch = await prisma.importBatch.create({
      data: {
        type: "PARTS_STOCK",
        fileName: req.file.originalname,
        fileHash,
        uploadedById: req.user!.id,
        status: "VALIDATED",
        totalRows: rows.length,
        validRows,
        errorRows,
        duplicateRows,
        rows: { create: rowData },
      },
      include: { rows: { orderBy: { rowNumber: "asc" } } },
    });

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "UPLOAD",
      entity: "ImportBatch",
      entityId: batch.id,
      newValue: { type: "PARTS_STOCK", totalRows: rows.length, validRows, errorRows, duplicateRows },
    });

    res.status(201).json({ success: true, data: batch, message: "File validated. Review the preview, then confirm to import." });
  }),
);

importsRouter.post(
  "/:id/confirm",
  asyncHandler(async (req, res) => {
    const batch = await prisma.importBatch.findUnique({ where: { id: req.params.id }, include: { rows: true } });
    if (!batch) throw Errors.notFound("Import batch");
    if (batch.status !== "VALIDATED") {
      throw Errors.badRequest(`This batch is already ${batch.status.toLowerCase()}`, "INVALID_STATUS");
    }

    let newRecords = 0;
    let updatedRecords = 0;

    if (batch.type === "CDMS_VEHICLE") {
      const dealershipId = await getDefaultDealershipId();
      const matchedVins = new Set<string>();

      for (const row of batch.rows) {
        if (row.status !== "VALID") continue;
        const data = row.rawData as Record<string, string>;
        const vin = data["VIN"].trim();
        matchedVins.add(vin);

        const vehicleClass = data["Vehicle Type"].trim().toUpperCase() as "CV" | "PV";
        const modelName = data["Model"].trim();
        const variant = data["Variant"]?.trim() || null;

        let model = await prisma.vehicleModel.findFirst({ where: { name: modelName, variant, vehicleClass } });
        if (!model) {
          model = await prisma.vehicleModel.create({ data: { name: modelName, variant: variant ?? undefined, vehicleClass, dealershipId } });
        }

        const existing = await prisma.vehicle.findUnique({ where: { vin } });
        const cdmsLocationCode = data["CDMS Location"]?.trim();
        const matchedLocation = cdmsLocationCode
          ? await prisma.stockyardLocation.findFirst({ where: { code: cdmsLocationCode } })
          : null;

        if (existing) {
          await prisma.vehicle.update({
            where: { id: existing.id },
            data: {
              cdmsStatus: data["Status"].trim(),
              cdmsMatchStatus: "MATCHED",
              cdmsLastUpdated: new Date(),
              cdmsImportBatchId: batch.id,
              cdmsVehicleId: vin,
            },
          });
          updatedRecords++;
          await prisma.importRow.update({ where: { id: row.id }, data: { action: "UPDATED" } });
        } else {
          const statusOption = await prisma.vehicleStatusOption.findUnique({ where: { code: data["Status"].trim().toUpperCase().replace(/\s+/g, "_") } });
          await prisma.vehicle.create({
            data: {
              dealershipId,
              vin,
              chassisNumber: data["Chassis Number"].trim(),
              modelId: model.id,
              variant: variant ?? undefined,
              vehicleClass,
              dateReceived: data["Received Date"] ? new Date(data["Received Date"]) : undefined,
              invoiceDate: data["Invoice Date"] ? new Date(data["Invoice Date"]) : undefined,
              locationId: matchedLocation?.id,
              status: statusOption?.code ?? "IN_STOCK",
              cdmsStatus: data["Status"].trim(),
              cdmsMatchStatus: "MATCHED",
              cdmsLastUpdated: new Date(),
              cdmsImportBatchId: batch.id,
              cdmsVehicleId: vin,
            },
          });
          newRecords++;
          await prisma.importRow.update({ where: { id: row.id }, data: { action: "CREATED" } });
        }
      }

      // Each CDMS import is treated as a full extract: any vehicle we know
      // about that was not in this file has fallen out of CDMS stock.
      await prisma.vehicle.updateMany({
        where: { vin: { notIn: Array.from(matchedVins) } },
        data: { cdmsMatchStatus: "UNMATCHED", cdmsImportBatchId: batch.id },
      });
    } else if (batch.type === "PARTS_STOCK") {
      const dealershipId = await getDefaultDealershipId();

      for (const row of batch.rows) {
        if (row.status !== "VALID") continue;
        const data = row.rawData as Record<string, string>;
        const partNumber = data["Part Number"].trim();
        const quantity = Number(data["Quantity"].trim());

        const existing = await prisma.part.findUnique({ where: { partNumber } });

        await prisma.$transaction(async (tx) => {
          if (!existing) {
            const created = await tx.part.create({
              data: {
                partNumber,
                description: data["Description"]?.trim() || partNumber,
                dealershipId,
                systemStock: 0,
              },
            });
            if (quantity > 0) {
              await postPartTransaction(tx, {
                partId: created.id,
                type: "OPENING",
                quantity,
                userId: req.user!.id,
                referenceType: "ImportBatch",
                referenceId: batch.id,
                referenceNumber: batch.fileName,
                reason: "Opening stock from parts stock import",
              });
            }
            newRecords++;
            await tx.importRow.update({ where: { id: row.id }, data: { action: "CREATED" } });
          } else {
            const delta = quantity - existing.systemStock;
            if (delta !== 0) {
              await postPartTransaction(tx, {
                partId: existing.id,
                type: "ADJUSTMENT",
                quantity: delta,
                userId: req.user!.id,
                referenceType: "ImportBatch",
                referenceId: batch.id,
                referenceNumber: batch.fileName,
                reason: "DATA_CORRECTION",
                remarks: "Reconciled to imported stock file quantity",
              });
            }
            updatedRecords++;
            await tx.importRow.update({ where: { id: row.id }, data: { action: "UPDATED" } });
          }
        });
      }
    }

    await prisma.importBatch.update({
      where: { id: batch.id },
      data: { status: "IMPORTED", newRecords, updatedRecords },
    });

    const reconciliation = batch.type === "CDMS_VEHICLE" ? await runVehicleReconciliation(req.user!.id) : null;

    await writeAuditLog(prisma, {
      userId: req.user!.id,
      role: req.user!.roleName,
      action: "IMPORT",
      entity: "ImportBatch",
      entityId: batch.id,
      newValue: { newRecords, updatedRecords, reconciliation },
    });

    res.json({
      success: true,
      data: { newRecords, updatedRecords, reconciliation },
      message: `Import complete: ${newRecords} new, ${updatedRecords} updated`,
    });
  }),
);
