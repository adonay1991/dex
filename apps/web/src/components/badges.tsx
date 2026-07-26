import type { DecisionStatus, DecisionType } from "@dex/core";
import { STATUS_BADGE, shortDate, TYPE_BADGE } from "@/lib/format";

// Status is never color alone: symbol + text label, always (DESIGN §8).

export function TypeBadge({ type }: { type: DecisionType }) {
  return (
    <span
      title={type}
      className="rounded border border-neutral-700 px-1.5 py-0.5 font-mono text-[10px] tracking-wide text-neutral-400"
    >
      {TYPE_BADGE[type]}
    </span>
  );
}

export function StatusBadge({ status }: { status: DecisionStatus }) {
  const badge = STATUS_BADGE[status];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${badge.className}`}
    >
      <span aria-hidden="true">{badge.symbol}</span>
      {badge.label}
    </span>
  );
}

/** Derived overlay, not a status: a decided decision past its review date. */
export function ReviewOverdueBadge({ reviewBy }: { reviewBy: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-400">
      <span aria-hidden="true">⌛</span>
      REVIEW OVERDUE
      <span className="font-sans text-neutral-400">since {shortDate(reviewBy)}</span>
    </span>
  );
}
