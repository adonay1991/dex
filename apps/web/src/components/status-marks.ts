import type { DecisionStatus } from "@dex/core";

// Glyph and ink per status, with no words attached. It sits in its own module because the
// words now come from the dictionary, which only a client component can read: the marks
// themselves are needed on both sides of that line — by the client component that renders
// them (components/record-marks.tsx) and by the server modules that describe a status
// without rendering it (components/ui.tsx, lib/format.ts). A shared file is what keeps the
// dense row variant and the standalone mark from drifting apart; they did once, and the
// same status showed a different glyph depending on which view you were looking at.

export const STATUS_INK: Record<DecisionStatus, string> = {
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
export const STATUS_MARK: Record<DecisionStatus, string> = {
  draft: "○",
  decided: "●",
  challenged: "⚠",
  superseded: "◌",
  reverted: "↩",
  merged: "⇉",
};
