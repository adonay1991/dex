// Shared primitives for the archive. Every status is form + word + colour, never colour
// alone: these labels get read on a projector in a meeting.
//
// The three marks that carry words — StatusMark, TypeLabel, ReviewOverdue — read them from
// the dictionary, so they are client components living in components/record-marks.tsx and
// are re-exported here: every caller keeps importing the archive's furniture from one
// place, and a Server Component renders them exactly as before. The glyph and the ink of a
// status, which have no language, are in components/status-marks.ts.

export { ReviewOverdue, StatusMark, TypeLabel } from "@/components/record-marks";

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
