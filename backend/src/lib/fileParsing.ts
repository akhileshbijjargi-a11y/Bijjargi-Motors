import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { AppError } from "./errors.js";

export type ParsedRow = Record<string, string>;

export function hashFile(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

// Accepts .csv or .xlsx and normalizes both to an array of header-keyed
// string rows so the rest of the import pipeline is format-agnostic.
export async function parseTabularFile(buffer: Buffer, filename: string): Promise<ParsedRow[]> {
  const extension = filename.toLowerCase().split(".").pop();

  if (extension === "csv") {
    const records = parse(buffer, { columns: true, skip_empty_lines: true, trim: true }) as ParsedRow[];
    return records;
  }

  if (extension === "xlsx" || extension === "xls") {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];

    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      headers[colNumber] = String(cell.value ?? "").trim();
    });

    const rows: ParsedRow[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const record: ParsedRow = {};
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const header = headers[colNumber];
        if (!header) return;
        const value = cell.value;
        record[header] =
          value === null || value === undefined
            ? ""
            : value instanceof Date
              ? value.toISOString()
              : typeof value === "object" && "text" in value
                ? String((value as { text: unknown }).text)
                : String(value);
      });
      if (Object.values(record).some((v) => v !== "")) rows.push(record);
    });
    return rows;
  }

  throw new AppError(400, `Unsupported file type ".${extension}" — upload a .csv or .xlsx file`, "UNSUPPORTED_FILE_TYPE");
}
