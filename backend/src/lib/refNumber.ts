// Generates a human-readable reference number when the caller does not
// supply their own (e.g. an actual GRN number from Tata Motors paperwork).
export function generateReferenceNumber(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}
