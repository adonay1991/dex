import type { DecisionEventType, DecisionStatus, DecisionType, EvidenceKind } from "@dex/core";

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

export const STATUS_BADGE: Record<DecisionStatus, StatusBadge> = {
  draft: {
    symbol: "○",
    label: "DRAFT",
    className: "border-status-draft/50 bg-status-draft/10 text-status-draft",
  },
  decided: {
    symbol: "●",
    label: "DECIDED",
    className: "border-status-decided/50 bg-status-decided/10 text-status-decided",
  },
  challenged: {
    symbol: "⚠",
    label: "CHALLENGED",
    className: "border-status-challenged/50 bg-status-challenged/10 text-status-challenged",
  },
  superseded: {
    symbol: "◌",
    label: "SUPERSEDED",
    className: "border-status-terminal/50 bg-status-terminal/10 text-status-terminal",
  },
  reverted: {
    symbol: "↩",
    label: "REVERTED",
    className: "border-status-terminal/50 bg-status-terminal/10 text-status-terminal",
  },
  merged: {
    symbol: "⇉",
    label: "MERGED",
    className: "border-status-terminal/50 bg-status-terminal/10 text-status-terminal",
  },
};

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
