import type { ParsedRow } from "../../lib/fileParsing.js";

export interface RowValidation {
  status: "VALID" | "ERROR" | "DUPLICATE";
  errorMessage?: string;
}

const VEHICLE_REQUIRED_COLUMNS = ["VIN", "Chassis Number", "Model", "Vehicle Type", "Status"];
const PARTS_REQUIRED_COLUMNS = ["Part Number", "Quantity"];

export function missingColumns(rows: ParsedRow[], required: string[]): string[] {
  if (rows.length === 0) return required;
  const present = new Set(Object.keys(rows[0]));
  return required.filter((c) => !present.has(c));
}

export function validateCdmsVehicleRow(row: ParsedRow, seenVins: Set<string>): RowValidation {
  const vin = row["VIN"]?.trim();
  const chassis = row["Chassis Number"]?.trim();
  const vehicleType = row["Vehicle Type"]?.trim().toUpperCase();
  const status = row["Status"]?.trim();
  const model = row["Model"]?.trim();

  if (!vin) return { status: "ERROR", errorMessage: "VIN is required" };
  if (seenVins.has(vin)) return { status: "DUPLICATE", errorMessage: `Duplicate VIN ${vin} within this file` };
  if (!chassis) return { status: "ERROR", errorMessage: "Chassis Number is required" };
  if (!model) return { status: "ERROR", errorMessage: "Model is required" };
  if (vehicleType !== "CV" && vehicleType !== "PV") {
    return { status: "ERROR", errorMessage: `Vehicle Type must be CV or PV (got "${row["Vehicle Type"]}")` };
  }
  if (!status) return { status: "ERROR", errorMessage: "Status is required" };

  return { status: "VALID" };
}

export function validatePartsStockRow(row: ParsedRow, seenPartNumbers: Set<string>): RowValidation {
  const partNumber = row["Part Number"]?.trim();
  const quantityRaw = row["Quantity"]?.trim();

  if (!partNumber) return { status: "ERROR", errorMessage: "Part Number is required" };
  if (seenPartNumbers.has(partNumber)) {
    return { status: "DUPLICATE", errorMessage: `Duplicate Part Number ${partNumber} within this file` };
  }
  if (quantityRaw === undefined || quantityRaw === "") return { status: "ERROR", errorMessage: "Quantity is required" };
  const quantity = Number(quantityRaw);
  if (!Number.isFinite(quantity) || quantity < 0 || !Number.isInteger(quantity)) {
    return { status: "ERROR", errorMessage: `Quantity must be a non-negative whole number (got "${row["Quantity"]}")` };
  }

  return { status: "VALID" };
}

export { VEHICLE_REQUIRED_COLUMNS, PARTS_REQUIRED_COLUMNS };
