import type { DecisionEventType, DecisionStatus, DecisionType, EvidenceKind } from "@dex/core";
import { DECISION_STATUSES } from "@dex/core";
import { STATUS_INK_CLASS, STATUS_LABEL, STATUS_SYMBOL } from "@/components/ui";

// Presentation helpers shared by the timeline and the decision detail. Contract rule
// (DESIGN §8): status is never conveyed by color alone — every badge carries a symbol
// AND a text label.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// UTC everywhere: the same string must render on the server and after hydration.
const shortDateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return shortDateFormatter.format(parsed);
}

const marginDayFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
});
const utcYearFormatter = new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "UTC" });

/**
 * The date as it is written in the left margin of a ledger: "24 JUL", with the year only
 * when the entry is not from the current one ("24 JUL 25"). Short enough for the margin
 * column at every breakpoint.
 */
export function marginDate(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  const day = marginDayFormatter.format(parsed).toUpperCase();
  const year = utcYearFormatter.format(parsed);
  return year === utcYearFormatter.format(now) ? day : `${day} ${year.slice(2)}`;
}

export type RecencyBand = "today" | "week" | "earlier";

export const RECENCY_BAND_LABEL: Record<RecencyBand, string> = {
  today: "Today",
  week: "This week",
  earlier: "Earlier",
};

/** Which section of the ledger an entry belongs to. Future dates read as today's news. */
export function recencyBand(iso: string | null | undefined, now: Date = new Date()): RecencyBand {
  if (!iso) return "earlier";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "earlier";
  const diff = now.getTime() - at;
  if (diff < DAY) return "today";
  if (diff < WEEK) return "week";
  return "earlier";
}

/** "just now" · "42m ago" · "5h ago" · "3d ago" · "6w ago" · absolute date beyond ~3 months. */
export function relativeAge(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "—";
  const diff = now.getTime() - at;
  if (diff < 0) return "scheduled";
  if (diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < WEEK) return `${Math.floor(diff / DAY)}d ago`;
  if (diff < 12 * WEEK) return `${Math.floor(diff / WEEK)}w ago`;
  return shortDate(iso);
}

export const TYPE_BADGE: Record<DecisionType, string> = {
  architecture: "ARCH",
  product: "PROD",
  agreement: "AGRM",
  workaround: "WKRD",
  process: "PROC",
  other: "OTHR",
};

export interface StatusBadge {
  symbol: string;
  label: string;
  className: string;
}

/**
 * Ink per status, no fills: the archive writes in different inks, it does not highlight.
 * Derived from the marks in components/ui.tsx so the dense row variant and the standalone
 * mark can never drift apart — they did once, and a status showed a different glyph
 * depending on which view you were looking at.
 */
export const STATUS_BADGE: Record<DecisionStatus, StatusBadge> = Object.fromEntries(
  DECISION_STATUSES.map((status) => [
    status,
    {
      symbol: STATUS_SYMBOL[status],
      label: STATUS_LABEL[status],
      className: STATUS_INK_CLASS[status],
    },
  ]),
) as Record<DecisionStatus, StatusBadge>;

/** Decorative glyph per evidence kind; the kind is always spelled out next to it. */
export const EVIDENCE_ICON: Record<EvidenceKind, string> = {
  commit: "◇",
  pull_request: "⇄",
  work_item: "▣",
  chat_excerpt: "❝",
  meeting: "◷",
  url: "↗",
  document: "▤",
};

export function eventLabel(eventType: DecisionEventType): string {
  return eventType.replace(/_/g, " ");
}

/**
 * Two weights of entry in the thread. Transitions move the record from one state to
 * another and are written in full ink; annotations sit beside it in a lighter hand.
 */
const TRANSITION_EVENTS = new Set<DecisionEventType>([
  "proposed",
  "decided",
  "challenged",
  "reaffirmed",
  "superseded",
  "reverted",
]);

export function isTransition(eventType: DecisionEventType): boolean {
  return TRANSITION_EVENTS.has(eventType);
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Derived overlay (never a status): a decided decision past its review date. */
export function isReviewOverdue(
  status: DecisionStatus,
  reviewBy: string | null | undefined,
  now: Date = new Date(),
): boolean {
  return status === "decided" && !!reviewBy && reviewBy < todayIso(now);
}

/** True when an event was recorded long after it happened (backfill marker, DESIGN §4.1). */
export function isBackdated(occurredAt: string, recordedAt: string): boolean {
  const occurred = Date.parse(occurredAt);
  const recorded = Date.parse(recordedAt);
  if (Number.isNaN(occurred) || Number.isNaN(recorded)) return false;
  return recorded - occurred > 7 * DAY;
}

/** Human direction for a relation as seen from the decision being displayed. */
export function relationLabel(relationType: string, direction: "outgoing" | "incoming"): string {
  const outgoing: Record<string, string> = {
    supersedes: "supersedes",
    depends_on: "depends on",
    conflicts_with: "conflicts with",
    reinstates: "reinstates",
  };
  const incoming: Record<string, string> = {
    supersedes: "superseded by",
    depends_on: "required by",
    conflicts_with: "conflicts with",
    reinstates: "reinstated by",
  };
  const map = direction === "outgoing" ? outgoing : incoming;
  return map[relationType] ?? relationType.replace(/_/g, " ");
}
