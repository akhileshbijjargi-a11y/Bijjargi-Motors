import type { Response } from "express";
import { stringify } from "csv-stringify/sync";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export interface ExportColumn {
  header: string;
  key: string;
}

// PRD section 37: exported filenames must be meaningful and reflect the
// active report + date, e.g. "Vehicle_Ageing_Report_2026-09-08".
export function reportFileName(reportName: string, extension: string): string {
  const date = new Date().toISOString().slice(0, 10);
  return `${reportName.replace(/\s+/g, "_")}_${date}.${extension}`;
}

export function sendCsv(res: Response, filename: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  const csv = stringify(rows, { header: true, columns: columns.map((c) => ({ key: c.key, header: c.header })) });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csv);
}

export async function sendXlsx(res: Response, filename: string, columns: ExportColumn[], rows: Record<string, unknown>[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Report");
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 2) }));
  sheet.getRow(1).font = { bold: true };
  rows.forEach((row) => sheet.addRow(row));

  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  await workbook.xlsx.write(res);
  res.end();
}

export function sendPdfTable(
  res: Response,
  filename: string,
  title: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

  const doc = new PDFDocument({ margin: 40, size: "A4", layout: columns.length > 5 ? "landscape" : "portrait" });
  doc.pipe(res);

  doc.fontSize(16).text(title, { align: "left" });
  doc.fontSize(9).fillColor("#666").text(`Generated ${new Date().toLocaleString()}`);
  doc.moveDown();

  const colWidth = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / columns.length;
  const startX = doc.page.margins.left;
  let y = doc.y;

  doc.fontSize(9).fillColor("#000");
  columns.forEach((col, i) => doc.text(col.header, startX + i * colWidth, y, { width: colWidth, ellipsis: true }));
  y += 16;
  doc.moveTo(startX, y).lineTo(doc.page.width - doc.page.margins.right, y).strokeColor("#ccc").stroke();
  y += 4;

  for (const row of rows) {
    if (y > doc.page.height - doc.page.margins.bottom - 20) {
      doc.addPage({ margin: 40, size: "A4", layout: columns.length > 5 ? "landscape" : "portrait" });
      y = doc.page.margins.top;
    }
    columns.forEach((col, i) => {
      const value = row[col.key];
      doc.text(value === null || value === undefined ? "" : String(value), startX + i * colWidth, y, {
        width: colWidth,
        ellipsis: true,
      });
    });
    y += 14;
  }

  doc.end();
}
