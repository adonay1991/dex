import type { DecisionRelationType, DecisionStatus } from "@dex/core";

// One ink per state, one hand per relation. Shared by the cards, the annotations, the
// minimap and the legend so the table reads as a single document.

export const STATUS_INK: Record<DecisionStatus, string> = {
  draft: "var(--color-ink-draft)",
  decided: "var(--color-ink-decided)",
  challenged: "var(--color-ink-challenged)",
  superseded: "var(--color-ink-closed)",
  reverted: "var(--color-ink-closed)",
  merged: "var(--color-ink-closed)",
};

export const TERMINAL_STAMP: Partial<Record<DecisionStatus, string>> = {
  superseded: "Superseded",
  reverted: "Reverted",
  merged: "Merged",
};

export interface RelationHand {
  stroke: string;
  width: number;
  /** SVG dash pattern; absent means an unbroken line. */
  dash?: string;
  /** Two parallel rules, the way a clerk strikes a contradiction. */
  doubled?: boolean;
  arrow: boolean;
  /** Reads source → target. */
  label: string;
  /** Spelled out in the legend, where the shape alone would not carry the meaning. */
  gloss: string;
}

/**
 * Every relation is told apart by line form first — solid, dashed, doubled, dotted — and
 * by ink second, so the graph survives a projector, a photocopy and colour blindness.
 */
export const RELATION_HAND: Record<DecisionRelationType, RelationHand> = {
  supersedes: {
    stroke: "var(--color-ink-decided)",
    width: 1.7,
    arrow: true,
    label: "supersedes",
    gloss: "the successor points back at the record it replaced",
  },
  depends_on: {
    stroke: "var(--color-ink-soft)",
    width: 1.2,
    dash: "5 4",
    arrow: true,
    label: "depends on",
    gloss: "what this record rests on",
  },
  conflicts_with: {
    stroke: "var(--color-ink-challenged)",
    width: 1.3,
    doubled: true,
    arrow: false,
    label: "conflicts with",
    gloss: "both directions at once — no arrow, it cuts both ways",
  },
  reinstates: {
    stroke: "var(--color-ink-decided)",
    width: 1.6,
    dash: "1 4",
    arrow: true,
    label: "reinstates",
    gloss: "brings back what an earlier record said",
  },
};
