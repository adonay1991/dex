import type { DecisionStatus, DecisionType } from "@dex/core";

// Shared primitives for the archive. Every status is form + word + colour, never colour
// alone: these labels get read on a projector in a meeting.

const STATUS_INK: Record<DecisionStatus, string> = {
  draft: "text-ink-draft",
  decided: "text-ink-decided",
  challenged: "text-ink-challenged",
  superseded: "text-ink-closed",
  reverted: "text-ink-closed",
  merged: "text-ink-closed",
};

/**
 * The canonical mark per status — the single source of truth for the whole app.
 * The three closed states are distinguishable from each other: a record replaced by a
 * successor, one undone with no replacement, and one folded into another are different
 * facts, and a reader scanning a list should not have to hover to tell them apart.
 */
const STATUS_MARK: Record<DecisionStatus, string> = {
  draft: "○",
  decided: "●",
  challenged: "⚠",
  superseded: "◌",
  reverted: "↩",
  merged: "⇉",
};

const STATUS_WORD: Record<DecisionStatus, string> = {
  draft: "Draft",
  decided: "Decided",
  challenged: "Challenged",
  superseded: "Superseded",
  reverted: "Reverted",
  merged: "Merged",
};

export const STATUS_LABEL: Record<DecisionStatus, string> = STATUS_WORD;
export const STATUS_SYMBOL: Record<DecisionStatus, string> = STATUS_MARK;
export const STATUS_INK_CLASS: Record<DecisionStatus, string> = STATUS_INK;

export function StatusMark({ status }: { status: DecisionStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${STATUS_INK[status]}`}>
      <span aria-hidden="true">{STATUS_MARK[status]}</span>
      <span className="font-medium tracking-wide">{STATUS_WORD[status]}</span>
    </span>
  );
}

const TYPE_WORD: Record<DecisionType, string> = {
  architecture: "Architecture",
  product: "Product",
  agreement: "Agreement",
  workaround: "Workaround",
  process: "Process",
  other: "Other",
};

/** Kinds are set as a small-caps label, the way a file card is annotated. */
export function TypeLabel({ type }: { type: DecisionType }) {
  return <span className="margin-note text-ink-soft">{TYPE_WORD[type] ?? type}</span>;
}

/** The docket number. Always mono, always the first thing you can grab. */
export function Docket({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-docket tracking-[0.08em] text-ink-soft">{children}</span>;
}

/**
 * The signature element: an overprinted stamp on records that are closed. Deliberately
 * the only loud thing on the page, so it is reserved for terminal states. `compact` is
 * for dense lists, where a full-size stamp on every other row starts shouting.
 */
export function Stamp({
  children,
  compact = false,
}: {
  children: React.ReactNode;
  compact?: boolean;
}) {
  return <span className={compact ? "stamp stamp-compact" : "stamp"}>{children}</span>;
}

/**
 * Derived overlay, not a status (contract §3): a decision still in force whose review
 * date has passed. Red ink in the margin, the way a reader flags a page to revisit.
 */
export function ReviewOverdue({ since }: { since: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-challenged">
      <span aria-hidden="true">⌛</span>
      <span className="font-medium">Review overdue</span>
      <span className="text-ink-faint">since {since}</span>
    </span>
  );
}

export function Rule({ className = "" }: { className?: string }) {
  return <hr className={`rule-hairline border-t ${className}`} />;
}

/** Section heading in the archive's voice: small, spaced, quiet. */
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="margin-note mb-2 text-ink-faint">{children}</h2>;
}

export const buttonClass =
  "inline-flex items-center gap-1.5 rounded-[3px] border border-paper-line bg-transparent px-2.5 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-stamp hover:text-stamp disabled:opacity-50";

export const primaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-[3px] bg-stamp px-3 py-1.5 text-xs font-medium text-paper transition-colors hover:bg-stamp-soft disabled:opacity-50";

/** The field itself, without a width: compose it with a width class. */
export const fieldBaseClass =
  "rounded-[3px] border border-paper-line bg-paper px-2.5 py-1.5 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-stamp";

/** The common case: a field that fills its column. */
export const fieldClass = `w-full ${fieldBaseClass}`;

export const fieldLabelClass = "margin-note mb-1 block text-ink-soft";
