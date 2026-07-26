import type { DecisionStatus, DecisionType } from "@dex/core";
import { ReviewOverdue, StatusMark } from "@/components/ui";
import { TYPE_BADGE } from "@/lib/format";

// Status is never color alone: symbol + text label, always (DESIGN §8). The archive marks
// are defined once in components/ui.tsx; these are the dense variants used inside rows.

/** The four-letter classification code, the way it is written on a file tab. */
export function TypeBadge({ type }: { type: DecisionType }) {
  return (
    <span title={type} className="margin-note text-ink-faint">
      {TYPE_BADGE[type]}
    </span>
  );
}

export function StatusBadge({ status }: { status: DecisionStatus }) {
  return <StatusMark status={status} />;
}

/**
 * Derived overlay, not a status (DESIGN §3): a decided decision past its review date.
 * Written in red ink in the margin, the way a reader flags a page that needs revisiting.
 * Identical to `ReviewOverdue` by design — the words and the date format are written once,
 * so the flag cannot say one thing in a list and another on the record. The alias stays
 * because the rows have always called it a badge.
 */
export function ReviewOverdueBadge({ reviewBy }: { reviewBy: string }) {
  return <ReviewOverdue reviewBy={reviewBy} />;
}
