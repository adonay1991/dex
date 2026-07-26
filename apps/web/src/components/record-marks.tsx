"use client";

import type { DecisionStatus, DecisionType } from "@dex/core";
import { STATUS_INK, STATUS_MARK } from "@/components/status-marks";
import { useDict, useI18n } from "@/i18n/provider";
import { shortDate } from "@/lib/format";

// The three marks that put words on a record — its status, its kind, and the red flag in
// the margin when a review is overdue. They are client components for one reason: the
// words are read from the dictionary, and a Server Component cannot use a hook. They are
// re-exported from components/ui.tsx so every caller keeps importing them from the one
// place the archive's furniture lives, server or client alike.

export function StatusMark({ status }: { status: DecisionStatus }) {
  const dict = useDict();

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${STATUS_INK[status]}`}>
      <span aria-hidden="true">{STATUS_MARK[status]}</span>
      <span className="font-medium tracking-wide">{dict.status[status]}</span>
    </span>
  );
}

/** Kinds are set as a small-caps label, the way a file card is annotated. */
export function TypeLabel({ type }: { type: DecisionType }) {
  const dict = useDict();

  return <span className="margin-note text-ink-soft">{dict.decisionTypes[type] ?? type}</span>;
}

/**
 * Derived overlay, not a status (contract §3): a decision still in force whose review
 * date has passed. Red ink in the margin, the way a reader flags a page to revisit.
 *
 * It takes the stored date and writes it itself: the flag is the one place the review date
 * is read out, and a caller passing a pre-formatted string would be formatting it without
 * knowing the language.
 */
export function ReviewOverdue({ reviewBy }: { reviewBy: string }) {
  const fmt = useI18n();
  const { overdue } = fmt.dict.shell.marks;

  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-challenged">
      <span aria-hidden="true">⌛</span>
      <span className="font-medium">{overdue.title}</span>
      <span className="text-ink-faint">{overdue.since(shortDate(reviewBy, fmt))}</span>
    </span>
  );
}
