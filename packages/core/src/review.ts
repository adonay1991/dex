import type { DecisionEventType, DecisionStatus } from "./enums";

// The review overlay (DESIGN §3: an overlay, never a status) and the one exception that
// makes it honest — kept here, next to the projection, because three surfaces read it and
// two of them used to disagree about the same row.
//
// `reaffirmDecision` — the "Revalidate" button Health puts on an overdue row — appends a
// `reaffirmed` event and deliberately does NOT move `review_by`. Without the exception the
// mark can never be cleared by the very gesture it asks for: Health dropped the row while
// the timeline and the record kept it red forever.

/** `review_due` is the alarm itself, not a revalidation, so it never settles anything. */
const REVALIDATION_EVENTS: ReadonlySet<string> = new Set(["reaffirmed", "review_extended"]);

export interface RevalidationEvent {
  eventType: DecisionEventType | string;
  /**
   * When it happened. Deliberately not `recorded_at`: a revalidation backdated to before
   * the review date did not revalidate anything. `emit_review_due` (migration 0002) filters
   * on `recorded_at` because its job is only to avoid filing the alarm twice.
   */
  occurredAt: string;
}

/** Latest revalidation instant among the events given, or null when there is none. */
export function latestRevalidation(events: readonly RevalidationEvent[]): string | null {
  let latest: string | null = null;
  for (const event of events) {
    if (!REVALIDATION_EVENTS.has(event.eventType)) continue;
    if (latest === null || Date.parse(event.occurredAt) > Date.parse(latest)) {
      latest = event.occurredAt;
    }
  }
  return latest;
}

/**
 * A decided decision past its review date, unless it was revalidated after that date.
 *
 * `revalidatedAt` is the output of `latestRevalidation` over the decision's events. Callers
 * that genuinely have no event data pass null and get the plain date rule — which is what
 * every caller used to do, silently.
 */
export function isReviewOverdue(
  status: DecisionStatus | string,
  reviewBy: string | null | undefined,
  revalidatedAt: string | null = null,
  now: Date = new Date(),
): boolean {
  if (status !== "decided" || !reviewBy) return false;
  if (reviewBy >= now.toISOString().slice(0, 10)) return false;
  if (!revalidatedAt) return true;
  // The date is compared at UTC midnight, the same instant `review_by::timestamptz` yields
  // in the database, so client and SQL cannot disagree on the boundary day.
  return Date.parse(revalidatedAt) < Date.parse(`${reviewBy}T00:00:00Z`);
}
