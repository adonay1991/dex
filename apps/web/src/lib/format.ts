import type {
  ActorKind,
  DecisionEventType,
  DecisionStatus,
  DecisionType,
  EvidenceKind,
  ParticipantRole,
} from "@dex/core";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { en } from "@/i18n/dictionaries/en";

// Presentation helpers shared by the timeline, the decision detail, triage and the canvas.
// Contract rule (DESIGN §8): status is never conveyed by color alone — every badge carries
// a symbol AND a text label.
//
// These run on both sides of the server/client line, so none of them may reach for a hook:
// `useDict()` inside this module would make it unusable from a Server Component. Instead
// every helper that says a word takes the reader's language as an argument — the same
// `{ locale, dict }` pair `useI18n()` returns, which a Server Component builds from
// `params.locale` and a client component passes straight through.

/**
 * What a formatter needs to speak: the locale for dates, the dictionary for words.
 * Structurally identical to what `useI18n()` returns, so it is never constructed by hand
 * in a client component.
 */
export interface Fmt {
  locale: Locale;
  dict: Dictionary;
}

/**
 * The fallback for the few call sites that have not been handed a language yet. English is
 * the reference dictionary, so this degrades to the words the app shipped with rather than
 * to blanks — but a reader in Spanish would see English, which is a bug wherever it shows.
 */
const EN: Fmt = { locale: "en", dict: en };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// UTC everywhere: the same string must render on the server and after hydration.
// Formatters are memoised because building one is not free and these run per row.
const SHORT_DATE_TAG: Record<Locale, string> = { en: "en-US", es: "es-ES" };
/** Day first in both languages: the margin reads "24 JUL", never "JUL 24". */
const MARGIN_DATE_TAG: Record<Locale, string> = { en: "en-GB", es: "es-ES" };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tag: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tag}|${JSON.stringify(options)}`;
  const cached = formatters.get(key);
  if (cached) return cached;
  const built = new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" });
  formatters.set(key, built);
  return built;
}

export function shortDate(iso: string | null | undefined, fmt: Fmt = EN): string {
  if (!iso) return fmt.dict.timeline.age.unknown;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return fmt.dict.timeline.age.unknown;
  return formatter(SHORT_DATE_TAG[fmt.locale], {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

/**
 * The date as it is written in the left margin of a ledger: "24 JUL", with the year only
 * when the entry is not from the current one ("24 JUL 25"). Short enough for the margin
 * column at every breakpoint.
 */
export function marginDate(
  iso: string | null | undefined,
  fmt: Fmt = EN,
  now: Date = new Date(),
): string {
  if (!iso) return fmt.dict.timeline.age.unknown;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return fmt.dict.timeline.age.unknown;
  const tag = MARGIN_DATE_TAG[fmt.locale];
  const day = formatter(tag, { day: "2-digit", month: "short" }).format(parsed).toUpperCase();
  const years = formatter(tag, { year: "numeric" });
  const year = years.format(parsed);
  return year === years.format(now) ? day : `${day} ${year.slice(2)}`;
}

export type RecencyBand = "today" | "week" | "earlier";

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

export function recencyBandLabel(band: RecencyBand, fmt: Fmt = EN): string {
  return fmt.dict.timeline.bands[band];
}

/** "just now" · "42m ago" · "5h ago" · "3d ago" · "6w ago" · absolute date beyond ~3 months. */
export function relativeAge(
  iso: string | null | undefined,
  fmt: Fmt = EN,
  now: Date = new Date(),
): string {
  const age = fmt.dict.timeline.age;
  if (!iso) return age.unknown;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return age.unknown;
  const diff = now.getTime() - at;
  if (diff < 0) return age.scheduled;
  if (diff < MINUTE) return age.justNow;
  if (diff < HOUR) return age.minutes(Math.floor(diff / MINUTE));
  if (diff < DAY) return age.hours(Math.floor(diff / HOUR));
  if (diff < WEEK) return age.days(Math.floor(diff / DAY));
  if (diff < 12 * WEEK) return age.weeks(Math.floor(diff / WEEK));
  return shortDate(iso, fmt);
}

/** The four-letter classification code. A code, not a word: the same in either language. */
export const TYPE_BADGE: Record<DecisionType, string> = {
  architecture: "ARCH",
  product: "PROD",
  agreement: "AGRM",
  workaround: "WKRD",
  process: "PROC",
  other: "OTHR",
};

export function statusLabel(status: DecisionStatus, fmt: Fmt = EN): string {
  return fmt.dict.status[status];
}

export function decisionTypeLabel(type: DecisionType, fmt: Fmt = EN): string {
  return fmt.dict.decisionTypes[type];
}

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

export function evidenceKindLabel(kind: EvidenceKind, fmt: Fmt = EN): string {
  return fmt.dict.record.evidenceKinds[kind];
}

export function eventLabel(eventType: DecisionEventType, fmt: Fmt = EN): string {
  return fmt.dict.record.events[eventType] ?? eventType.replace(/_/g, " ");
}

export function participantRoleLabel(role: ParticipantRole, fmt: Fmt = EN): string {
  return fmt.dict.record.roles[role] ?? role;
}

/** `captured_via` is a plain column, so an unknown channel is shown as it is stored. */
export function captureChannelLabel(channel: string, fmt: Fmt = EN): string {
  return fmt.dict.record.channels[channel as keyof Dictionary["record"]["channels"]] ?? channel;
}

/** The fields every actor-bearing row carries, whatever else the query selected. */
export interface ActorFields {
  actor_kind: ActorKind;
  actor_user_id: string | null;
  actor_agent: string | null;
}

/** Whose hand wrote an entry: a person's name when we have one, what it was when we don't. */
export function actorLabel(
  event: ActorFields,
  profiles: Map<string, string>,
  fmt: Fmt = EN,
): string {
  const actor = fmt.dict.timeline.actor;
  if (event.actor_kind === "system") return actor.system;
  if (event.actor_kind === "agent") return event.actor_agent ?? actor.agent;
  return (event.actor_user_id ? profiles.get(event.actor_user_id) : undefined) ?? actor.unknown;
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

// The review overlay lives in @dex/core (`isReviewOverdue`, `latestRevalidation`): Health,
// the digest and these views must apply the same rule, including the exception for a record
// revalidated after its review date.

/** True when an event was recorded long after it happened (backfill marker, DESIGN §4.1). */
export function isBackdated(occurredAt: string, recordedAt: string): boolean {
  const occurred = Date.parse(occurredAt);
  const recorded = Date.parse(recordedAt);
  if (Number.isNaN(occurred) || Number.isNaN(recorded)) return false;
  return recorded - occurred > 7 * DAY;
}

/** Human direction for a relation as seen from the decision being displayed. */
export function relationLabel(
  relationType: string,
  direction: "outgoing" | "incoming",
  fmt: Fmt = EN,
): string {
  const map = fmt.dict.record.relationLabels[direction];
  return map[relationType as keyof typeof map] ?? relationType.replace(/_/g, " ");
}
