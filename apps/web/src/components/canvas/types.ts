import type { DecisionStatus, DecisionType } from "@dex/core";

/**
 * What the side panel shows when a card is picked up. Assembled on the server — the
 * canvas never queries — so the client bundle carries data, not data access.
 */
export interface RecordSummary {
  number: number;
  title: string;
  status: DecisionStatus;
  decisionType: DecisionType;
  projectName: string | null;
  /** "decided · 3d ago", already formatted server-side to keep hydration honest. */
  lastEvent: string | null;
  /** Relations as sentences, written from this record's point of view. */
  relations: { text: string; href: string }[];
  href: string;
  focusHref: string;
  focused: boolean;
}
