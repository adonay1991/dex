import { describe, expect, test } from "bun:test";
import { isReviewOverdue, latestRevalidation } from "../src/review";

// The bug this file exists for: Health applied the "revalidated after the date" exception
// and the timeline did not, so the same row was overdue in one view and settled in the
// other — and the "Revalidate" button could never clear the mark it offered to clear.

const NOW = new Date("2026-07-26T10:00:00Z");

describe("isReviewOverdue", () => {
  test("only decided records carry the overlay", () => {
    for (const status of ["draft", "challenged", "superseded", "reverted", "merged"]) {
      expect(isReviewOverdue(status, "2026-01-01", null, NOW)).toBe(false);
    }
    expect(isReviewOverdue("decided", "2026-01-01", null, NOW)).toBe(true);
  });

  test("no review date, no overlay", () => {
    expect(isReviewOverdue("decided", null, null, NOW)).toBe(false);
    expect(isReviewOverdue("decided", undefined, null, NOW)).toBe(false);
  });

  test("the review date itself is not yet overdue", () => {
    expect(isReviewOverdue("decided", "2026-07-26", null, NOW)).toBe(false);
    expect(isReviewOverdue("decided", "2026-07-25", null, NOW)).toBe(true);
  });

  test("a revalidation after the review date settles it", () => {
    expect(isReviewOverdue("decided", "2026-06-01", "2026-06-02T09:00:00Z", NOW)).toBe(false);
  });

  test("a revalidation before the review date does not", () => {
    expect(isReviewOverdue("decided", "2026-06-01", "2026-05-30T09:00:00Z", NOW)).toBe(true);
  });

  test("the boundary is UTC midnight of the review date, as in SQL", () => {
    expect(isReviewOverdue("decided", "2026-06-01", "2026-06-01T00:00:00Z", NOW)).toBe(false);
    expect(isReviewOverdue("decided", "2026-06-01", "2026-05-31T23:59:59Z", NOW)).toBe(true);
  });

  test("offsets are compared as instants, not as strings", () => {
    // 2026-06-01T01:30+02:00 is 2026-05-31T23:30Z — before the boundary, though the string
    // sorts after it.
    expect(isReviewOverdue("decided", "2026-06-01", "2026-06-01T01:30:00+02:00", NOW)).toBe(true);
  });
});

describe("latestRevalidation", () => {
  test("picks the latest reaffirmed or review_extended", () => {
    const events = [
      { eventType: "reaffirmed", occurredAt: "2026-06-02T09:00:00Z" },
      { eventType: "review_extended", occurredAt: "2026-06-10T09:00:00Z" },
      { eventType: "reaffirmed", occurredAt: "2026-06-05T09:00:00Z" },
    ];
    expect(latestRevalidation(events)).toBe("2026-06-10T09:00:00Z");
  });

  test("ignores every other event type, review_due included", () => {
    const events = [
      { eventType: "review_due", occurredAt: "2026-07-01T09:00:00Z" },
      { eventType: "decided", occurredAt: "2026-07-02T09:00:00Z" },
      { eventType: "consequence_observed", occurredAt: "2026-07-03T09:00:00Z" },
    ];
    expect(latestRevalidation(events)).toBeNull();
  });

  test("compares instants, not strings", () => {
    const events = [
      { eventType: "reaffirmed", occurredAt: "2026-06-10T23:00:00Z" },
      { eventType: "reaffirmed", occurredAt: "2026-06-11T00:30:00+02:00" }, // = 22:30Z, earlier
    ];
    expect(latestRevalidation(events)).toBe("2026-06-10T23:00:00Z");
  });
});
