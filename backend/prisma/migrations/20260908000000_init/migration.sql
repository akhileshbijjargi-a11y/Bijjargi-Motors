-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "LocationType" AS ENUM ('STOCKYARD', 'ZONE', 'ROW', 'SLOT');

-- CreateEnum
CREATE TYPE "VehicleClass" AS ENUM ('CV', 'PV');

-- CreateEnum
CREATE TYPE "PhysicalStatus" AS ENUM ('FOUND', 'NOT_FOUND', 'FOUND_WRONG_LOCATION', 'UNEXPECTED_VEHICLE', 'DAMAGED', 'ON_HOLD', 'UNVERIFIED');

-- CreateEnum
CREATE TYPE "CdmsMatchStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'PENDING');

-- CreateEnum
CREATE TYPE "VerificationSessionStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PartTransactionType" AS ENUM ('OPENING', 'RECEIPT', 'RETAIL', 'WORKSHOP_ISSUE', 'RETURN_CUSTOMER', 'RETURN_WORKSHOP', 'RETURN_SUPPLIER', 'ADJUSTMENT', 'TRANSFER', 'WARRANTY', 'DAMAGED');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PartIssueType" AS ENUM ('RETAIL', 'WORKSHOP_ISSUE', 'TRANSFER', 'WARRANTY', 'DAMAGED');

-- CreateEnum
CREATE TYPE "PartReturnType" AS ENUM ('CUSTOMER', 'WORKSHOP', 'SUPPLIER');

-- CreateEnum
CREATE TYPE "AdjustmentReason" AS ENUM ('PHYSICAL_COUNT', 'DAMAGE', 'LOSS', 'FOUND_STOCK', 'DATA_CORRECTION', 'SYSTEM_ERROR', 'RETURN', 'OTHER');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StockCountStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "ImportType" AS ENUM ('CDMS_VEHICLE', 'PARTS_STOCK', 'TRANSACTION');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('VALIDATED', 'IMPORTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('VALID', 'ERROR', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "ImportRowAction" AS ENUM ('CREATED', 'UPDATED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ExceptionEntityType" AS ENUM ('VEHICLE', 'PART');

-- CreateEnum
CREATE TYPE "ExceptionType" AS ENUM ('VEHICLE_MISSING', 'VEHICLE_UNEXPECTED', 'VEHICLE_STATUS_MISMATCH', 'VEHICLE_UNVERIFIED', 'PARTS_SHORT', 'PARTS_EXCESS', 'PARTS_NOT_COUNTED');

-- CreateEnum
CREATE TYPE "ExceptionStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'IGNORED', 'APPROVED_ADJUSTMENT');

-- CreateTable
CREATE TABLE "Dealership" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "address" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Dealership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleStatusOption" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VehicleStatusOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "StockyardLocation" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "type" "LocationType" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "parentId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "StockyardLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleModel" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "variant" TEXT,
    "vehicleClass" "VehicleClass" NOT NULL,
    "fuelType" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "VehicleModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "chassisNumber" TEXT NOT NULL,
    "engineNumber" TEXT,
    "registrationNumber" TEXT,
    "modelId" TEXT NOT NULL,
    "variant" TEXT,
    "vehicleClass" "VehicleClass" NOT NULL,
    "fuelType" TEXT,
    "transmission" TEXT,
    "colour" TEXT,
    "dateReceived" TIMESTAMP(3),
    "source" TEXT,
    "invoiceNumber" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "locationId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_STOCK',
    "bookingStatus" TEXT,
    "deliveryStatus" TEXT,
    "cdmsVehicleId" TEXT,
    "cdmsStatus" TEXT,
    "cdmsLastUpdated" TIMESTAMP(3),
    "cdmsImportBatchId" TEXT,
    "cdmsMatchStatus" "CdmsMatchStatus" NOT NULL DEFAULT 'PENDING',
    "lastVerifiedDate" TIMESTAMP(3),
    "verifiedById" TEXT,
    "physicalStatus" "PhysicalStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verificationNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleMovement" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "fromLocationId" TEXT,
    "toLocationId" TEXT,
    "movedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "reason" TEXT,
    "remarks" TEXT,

    CONSTRAINT "VehicleMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleVerificationSession" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "scopeLocationId" TEXT,
    "startedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "status" "VerificationSessionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "expectedCount" INTEGER NOT NULL DEFAULT 0,
    "verifiedCount" INTEGER NOT NULL DEFAULT 0,
    "missingCount" INTEGER NOT NULL DEFAULT 0,
    "unexpectedCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "VehicleVerificationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleVerificationItem" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "scannedVin" TEXT NOT NULL,
    "outcome" "PhysicalStatus" NOT NULL,
    "locationId" TEXT,
    "verifiedById" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,

    CONSTRAINT "VehicleVerificationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartCategory" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PartCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Part" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "partNumber" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "categoryId" TEXT,
    "vehicleApplicability" TEXT,
    "unitOfMeasure" TEXT NOT NULL DEFAULT 'NOS',
    "tataMotorsPartNumber" TEXT,
    "minimumStock" INTEGER NOT NULL DEFAULT 0,
    "maximumStock" INTEGER,
    "reorderLevel" INTEGER NOT NULL DEFAULT 0,
    "binLocation" TEXT,
    "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "systemStock" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Part_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartTransaction" (
    "id" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "type" "PartTransactionType" NOT NULL,
    "quantityIn" INTEGER NOT NULL DEFAULT 0,
    "quantityOut" INTEGER NOT NULL DEFAULT 0,
    "balanceAfter" INTEGER NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "referenceNumber" TEXT,
    "userId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "remarks" TEXT,

    CONSTRAINT "PartTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartReceipt" (
    "id" TEXT NOT NULL,
    "grnNumber" TEXT NOT NULL,
    "receiptDate" TIMESTAMP(3) NOT NULL,
    "supplier" TEXT NOT NULL DEFAULT 'Tata Motors',
    "tataMotorsInvoiceNumber" TEXT,
    "deliveryChallan" TEXT,
    "remarks" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "receivedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartReceiptItem" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "quantityOrdered" INTEGER,
    "quantityReceived" INTEGER NOT NULL,
    "damagedQuantity" INTEGER NOT NULL DEFAULT 0,
    "shortQuantity" INTEGER NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalCost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "batchNumber" TEXT,
    "remarks" TEXT,

    CONSTRAINT "PartReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartIssue" (
    "id" TEXT NOT NULL,
    "issueNumber" TEXT NOT NULL,
    "type" "PartIssueType" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "partId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2),
    "discount" DECIMAL(12,2),
    "tax" DECIMAL(12,2),
    "total" DECIMAL(12,2),
    "salesInvoiceNumber" TEXT,
    "customerName" TEXT,
    "customerReference" TEXT,
    "jobCardNumber" TEXT,
    "vehicleReference" TEXT,
    "technicianDept" TEXT,
    "issuedById" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartReturn" (
    "id" TEXT NOT NULL,
    "returnNumber" TEXT NOT NULL,
    "type" "PartReturnType" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "partId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "originalReferenceId" TEXT,
    "reason" TEXT,
    "receivedById" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartAdjustment" (
    "id" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "previousQuantity" INTEGER NOT NULL,
    "newQuantity" INTEGER NOT NULL,
    "difference" INTEGER NOT NULL,
    "reason" "AdjustmentReason" NOT NULL,
    "supportingReference" TEXT,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "PartAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartStockCount" (
    "id" TEXT NOT NULL,
    "countNumber" TEXT NOT NULL,
    "categoryScope" TEXT,
    "rackScope" TEXT,
    "startedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "status" "StockCountStatus" NOT NULL DEFAULT 'IN_PROGRESS',

    CONSTRAINT "PartStockCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartStockCountItem" (
    "id" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "partId" TEXT NOT NULL,
    "systemQuantity" INTEGER NOT NULL,
    "physicalQuantity" INTEGER,
    "difference" INTEGER,
    "reason" TEXT,
    "adjustmentId" TEXT,

    CONSTRAINT "PartStockCountItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "type" "ImportType" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "ImportStatus" NOT NULL DEFAULT 'VALIDATED',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "duplicateRows" INTEGER NOT NULL DEFAULT 0,
    "newRecords" INTEGER NOT NULL DEFAULT 0,
    "updatedRecords" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "rawData" JSONB NOT NULL,
    "status" "ImportRowStatus" NOT NULL,
    "errorMessage" TEXT,
    "action" "ImportRowAction",

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exception" (
    "id" TEXT NOT NULL,
    "type" "ExceptionType" NOT NULL,
    "entityType" "ExceptionEntityType" NOT NULL,
    "vehicleId" TEXT,
    "partId" TEXT,
    "referenceLabel" TEXT NOT NULL,
    "cdmsValue" TEXT,
    "physicalValue" TEXT,
    "systemValue" TEXT,
    "description" TEXT,
    "status" "ExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolutionNotes" TEXT,

    CONSTRAINT "Exception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "role" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "oldValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT,
    "ipAddress" TEXT,
    "sessionInfo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Dealership_code_key" ON "Dealership"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Role_name_key" ON "Role"("name");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_roleId_permission_key" ON "RolePermission"("roleId", "permission");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleStatusOption_code_key" ON "VehicleStatusOption"("code");

-- CreateIndex
CREATE UNIQUE INDEX "StockyardLocation_dealershipId_type_code_key" ON "StockyardLocation"("dealershipId", "type", "code");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleModel_dealershipId_name_variant_key" ON "VehicleModel"("dealershipId", "name", "variant");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_vin_key" ON "Vehicle"("vin");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_chassisNumber_key" ON "Vehicle"("chassisNumber");

-- CreateIndex
CREATE INDEX "Vehicle_status_idx" ON "Vehicle"("status");

-- CreateIndex
CREATE INDEX "Vehicle_modelId_idx" ON "Vehicle"("modelId");

-- CreateIndex
CREATE INDEX "Vehicle_locationId_idx" ON "Vehicle"("locationId");

-- CreateIndex
CREATE INDEX "Vehicle_registrationNumber_idx" ON "Vehicle"("registrationNumber");

-- CreateIndex
CREATE INDEX "VehicleMovement_vehicleId_idx" ON "VehicleMovement"("vehicleId");

-- CreateIndex
CREATE INDEX "VehicleVerificationItem_sessionId_idx" ON "VehicleVerificationItem"("sessionId");

-- CreateIndex
CREATE INDEX "VehicleVerificationItem_vehicleId_idx" ON "VehicleVerificationItem"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "PartCategory_dealershipId_name_parentId_key" ON "PartCategory"("dealershipId", "name", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "Part_partNumber_key" ON "Part"("partNumber");

-- CreateIndex
CREATE INDEX "Part_categoryId_idx" ON "Part"("categoryId");

-- CreateIndex
CREATE INDEX "PartTransaction_partId_occurredAt_idx" ON "PartTransaction"("partId", "occurredAt");

-- CreateIndex
CREATE INDEX "PartTransaction_referenceType_referenceId_idx" ON "PartTransaction"("referenceType", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "PartReceipt_grnNumber_key" ON "PartReceipt"("grnNumber");

-- CreateIndex
CREATE INDEX "PartReceiptItem_partId_idx" ON "PartReceiptItem"("partId");

-- CreateIndex
CREATE UNIQUE INDEX "PartIssue_issueNumber_key" ON "PartIssue"("issueNumber");

-- CreateIndex
CREATE INDEX "PartIssue_partId_idx" ON "PartIssue"("partId");

-- CreateIndex
CREATE UNIQUE INDEX "PartReturn_returnNumber_key" ON "PartReturn"("returnNumber");

-- CreateIndex
CREATE INDEX "PartReturn_partId_idx" ON "PartReturn"("partId");

-- CreateIndex
CREATE UNIQUE INDEX "PartStockCount_countNumber_key" ON "PartStockCount"("countNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PartStockCountItem_adjustmentId_key" ON "PartStockCountItem"("adjustmentId");

-- CreateIndex
CREATE UNIQUE INDEX "PartStockCountItem_countId_partId_key" ON "PartStockCountItem"("countId", "partId");

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_type_fileHash_key" ON "ImportBatch"("type", "fileHash");

-- CreateIndex
CREATE INDEX "ImportRow_batchId_idx" ON "ImportRow"("batchId");

-- CreateIndex
CREATE INDEX "Exception_status_idx" ON "Exception"("status");

-- CreateIndex
CREATE INDEX "Exception_vehicleId_idx" ON "Exception"("vehicleId");

-- CreateIndex
CREATE INDEX "Exception_partId_idx" ON "Exception"("partId");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockyardLocation" ADD CONSTRAINT "StockyardLocation_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockyardLocation" ADD CONSTRAINT "StockyardLocation_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleModel" ADD CONSTRAINT "VehicleModel_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_modelId_fkey" FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_cdmsImportBatchId_fkey" FOREIGN KEY ("cdmsImportBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMovement" ADD CONSTRAINT "VehicleMovement_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMovement" ADD CONSTRAINT "VehicleMovement_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMovement" ADD CONSTRAINT "VehicleMovement_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleMovement" ADD CONSTRAINT "VehicleMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationSession" ADD CONSTRAINT "VehicleVerificationSession_scopeLocationId_fkey" FOREIGN KEY ("scopeLocationId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationSession" ADD CONSTRAINT "VehicleVerificationSession_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationItem" ADD CONSTRAINT "VehicleVerificationItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "VehicleVerificationSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationItem" ADD CONSTRAINT "VehicleVerificationItem_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationItem" ADD CONSTRAINT "VehicleVerificationItem_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "StockyardLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleVerificationItem" ADD CONSTRAINT "VehicleVerificationItem_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartCategory" ADD CONSTRAINT "PartCategory_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartCategory" ADD CONSTRAINT "PartCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "PartCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Part" ADD CONSTRAINT "Part_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Part" ADD CONSTRAINT "Part_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "PartCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartTransaction" ADD CONSTRAINT "PartTransaction_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartTransaction" ADD CONSTRAINT "PartTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReceipt" ADD CONSTRAINT "PartReceipt_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReceipt" ADD CONSTRAINT "PartReceipt_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReceiptItem" ADD CONSTRAINT "PartReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "PartReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReceiptItem" ADD CONSTRAINT "PartReceiptItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartIssue" ADD CONSTRAINT "PartIssue_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartIssue" ADD CONSTRAINT "PartIssue_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReturn" ADD CONSTRAINT "PartReturn_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartReturn" ADD CONSTRAINT "PartReturn_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartAdjustment" ADD CONSTRAINT "PartAdjustment_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartAdjustment" ADD CONSTRAINT "PartAdjustment_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartAdjustment" ADD CONSTRAINT "PartAdjustment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockCount" ADD CONSTRAINT "PartStockCount_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockCountItem" ADD CONSTRAINT "PartStockCountItem_countId_fkey" FOREIGN KEY ("countId") REFERENCES "PartStockCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockCountItem" ADD CONSTRAINT "PartStockCountItem_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartStockCountItem" ADD CONSTRAINT "PartStockCountItem_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "PartAdjustment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_partId_fkey" FOREIGN KEY ("partId") REFERENCES "Part"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

