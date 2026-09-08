import { differenceInCalendarDays } from "date-fns";

// PRD section 39/32: fixed ageing buckets used across the vehicle ageing
// report and the dashboard.
export const AGEING_BUCKETS = [
  { label: "0-30 days", min: 0, max: 30 },
  { label: "31-60 days", min: 31, max: 60 },
  { label: "61-90 days", min: 61, max: 90 },
  { label: "91-120 days", min: 91, max: 120 },
  { label: "121-180 days", min: 121, max: 180 },
  { label: "180+ days", min: 181, max: Infinity },
] as const;

export function calculateAgeInDays(receivedDate: Date, asOf: Date = new Date()): number {
  return Math.max(0, differenceInCalendarDays(asOf, receivedDate));
}

export function ageingBucketFor(ageInDays: number): string {
  const bucket = AGEING_BUCKETS.find((b) => ageInDays >= b.min && ageInDays <= b.max);
  return bucket?.label ?? AGEING_BUCKETS[AGEING_BUCKETS.length - 1].label;
}
