import type { DecisionStatus, DecisionType } from "@dex/core";
import { StatusMark } from "@/components/ui";
import { shortDate, TYPE_BADGE } from "@/lib/format";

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
 */
export function ReviewOverdueBadge({ reviewBy }: { reviewBy: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-challenged">
      <span aria-hidden="true">⌛</span>
      <span className="font-medium">Review overdue</span>
      <span className="text-ink-faint">since {shortDate(reviewBy)}</span>
    </span>
  );
}
