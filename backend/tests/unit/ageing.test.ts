import { describe, expect, it } from "vitest";
import { AGEING_BUCKETS, ageingBucketFor, calculateAgeInDays } from "../../src/lib/ageing.js";

describe("calculateAgeInDays", () => {
  // Ageing is measured in the dealership's local calendar days, so the tests
  // build dates in local time and pass regardless of the machine's timezone.
  const asOf = new Date(2026, 5, 30, 12, 0, 0);

  it("counts calendar days between receipt and the as-of date", () => {
    expect(calculateAgeInDays(new Date(2026, 5, 30, 1, 0), asOf)).toBe(0);
    expect(calculateAgeInDays(new Date(2026, 5, 29, 23, 0), asOf)).toBe(1); // late last night is still "1 day old"
    expect(calculateAgeInDays(new Date(2026, 4, 31, 12, 0), asOf)).toBe(30);
    expect(calculateAgeInDays(new Date(2025, 5, 30, 12, 0), asOf)).toBe(365);
  });

  it("never returns a negative age for a received date in the future", () => {
    expect(calculateAgeInDays(new Date(2026, 6, 15, 12, 0), asOf)).toBe(0);
  });

  it("defaults the as-of date to now", () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000);
    expect(calculateAgeInDays(tenDaysAgo)).toBe(10);
  });
});

describe("ageingBucketFor (PRD ageing buckets)", () => {
  it.each([
    [0, "0-30 days"],
    [30, "0-30 days"],
    [31, "31-60 days"],
    [60, "31-60 days"],
    [61, "61-90 days"],
    [90, "61-90 days"],
    [91, "91-120 days"],
    [120, "91-120 days"],
    [121, "121-180 days"],
    [180, "121-180 days"],
    [181, "180+ days"],
    [2000, "180+ days"],
  ])("age %i days falls in %s", (age, label) => {
    expect(ageingBucketFor(age)).toBe(label);
  });

  it("defines contiguous, non-overlapping buckets", () => {
    for (let i = 1; i < AGEING_BUCKETS.length; i++) {
      expect(AGEING_BUCKETS[i].min).toBe(AGEING_BUCKETS[i - 1].max + 1);
    }
  });
});
