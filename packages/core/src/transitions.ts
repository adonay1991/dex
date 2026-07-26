import { type DecisionEventType, type DecisionStatus, TERMINAL_STATUSES } from "./enums";

// State machine of the canonical contract (DESIGN §3/§4).
//
// The status of a decision is NEVER stored truth: it is a projection recomputed from
// the append-only event log. `recomputeStatus` below is the reference implementation;
// the SQL function `recompute_decision_status` must stay behaviorally identical to it
// (the test suite in test/transitions.test.ts is the shared spec).

/** Transitional events and the status they project. Everything else leaves status untouched. */
export const TRANSITION_TARGET = {
  proposed: "draft",
  decided: "decided",
  challenged: "challenged",
  reaffirmed: "decided",
  superseded: "superseded",
  reverted: "reverted",
} as const satisfies Partial<Record<DecisionEventType, DecisionStatus>>;

export type TransitionalEventType = keyof typeof TRANSITION_TARGET;

export function isTransitional(eventType: DecisionEventType): eventType is TransitionalEventType {
  return eventType in TRANSITION_TARGET;
}

export function isTerminal(status: DecisionStatus): boolean {
  return (TERMINAL_STATUSES as readonly DecisionStatus[]).includes(status);
}

/**
 * Events a client may append directly. Excluded on purpose:
 * - `superseded`: auto-emitted by the system when a `supersedes` relation is created.
 * - `review_due`: emitted by the scheduled job only.
 */
export const USER_APPENDABLE_EVENT_TYPES = [
  "proposed",
  "decided",
  "clarified",
  "noted",
  "implemented",
  "consequence_observed",
  "challenged",
  "reaffirmed",
  "reverted",
  "retracted",
  "review_extended",
] as const satisfies readonly DecisionEventType[];

/** On a terminal decision, only these event types remain appendable (posthumous record). */
export const TERMINAL_ALLOWED_EVENT_TYPES = [
  "clarified",
  "noted",
  "consequence_observed",
  "retracted",
] as const satisfies readonly DecisionEventType[];

/** Minimal shape `recomputeStatus` needs; matches `decision_event` columns. */
export interface ProjectableEvent {
  id: string;
  eventType: DecisionEventType;
  /** When it happened in the real world (backdatable). ISO 8601, offset allowed. */
  occurredAt: string;
  /** When it was inserted (immutable). ISO 8601, offset allowed. */
  recordedAt: string;
  /** Insertion order within the decision. Tie-breaker only. */
  seq: number;
  /** For `retracted` events: the id of the event being retracted. */
  retractsEventId?: string | null;
}

/** Options for `recomputeStatus`. */
export interface RecomputeOptions {
  /**
   * True when the decision was merged into another (decision.merged_into_id set by the
   * merge RPC). `merged` is a terminal status applied by that RPC, never derived from
   * events — the projection short-circuits so later posthumous events can't overwrite it.
   */
  merged?: boolean;
}

/**
 * Resolve which events are effectively retracted, honoring retraction chains:
 * retracting a `retracted` event reinstates its target (append-only undo of an undo).
 * A retraction is ACTIVE unless it is itself the target of an active retraction.
 */
export function resolveRetractedIds(events: readonly ProjectableEvent[]): Set<string> {
  const retractions = events.filter(
    (e): e is ProjectableEvent & { retractsEventId: string } =>
      e.eventType === "retracted" && typeof e.retractsEventId === "string",
  );
  const targetedBy = new Map<string, ProjectableEvent[]>();
  for (const r of retractions) {
    const list = targetedBy.get(r.retractsEventId) ?? [];
    list.push(r);
    targetedBy.set(r.retractsEventId, list);
  }

  const activeCache = new Map<string, boolean>();
  function isActive(retraction: ProjectableEvent, seen: Set<string>): boolean {
    const cached = activeCache.get(retraction.id);
    if (cached !== undefined) return cached;
    if (seen.has(retraction.id)) return false; // defensive: cycles cannot occur in an append-only log
    seen.add(retraction.id);
    const attackers = targetedBy.get(retraction.id) ?? [];
    const active = !attackers.some((a) => isActive(a, seen));
    activeCache.set(retraction.id, active);
    return active;
  }

  const retracted = new Set<string>();
  for (const r of retractions) {
    if (isActive(r, new Set())) retracted.add(r.retractsEventId);
  }
  return retracted;
}

/**
 * Reference projection: derive the decision status from its full event log.
 *
 * Rules (DESIGN §4.1–4.4):
 * 1. `merged` short-circuits: it is applied by the merge RPC and nothing overrides it.
 * 2. Effectively-retracted events are ignored (chains resolved: retracting a retraction
 *    reinstates its target). The `retracted` event itself is non-transitional.
 * 3. Transitional events are ordered by INSTANT (occurredAt, then recordedAt, then seq)
 *    — never by string comparison nor insertion order — so backdated history and mixed
 *    UTC-offset timestamps project correctly, byte-identical to timestamptz ordering in SQL.
 * 4. Status = target of the last transitional event; `draft` when there is none.
 */
export function recomputeStatus(
  events: readonly ProjectableEvent[],
  options: RecomputeOptions = {},
): DecisionStatus {
  if (options.merged) return "merged";

  const retractedIds = resolveRetractedIds(events);

  const transitional = events
    .filter((e) => !retractedIds.has(e.id) && isTransitional(e.eventType))
    .sort(
      (a, b) =>
        Date.parse(a.occurredAt) - Date.parse(b.occurredAt) ||
        Date.parse(a.recordedAt) - Date.parse(b.recordedAt) ||
        a.seq - b.seq,
    );

  const last = transitional.at(-1);
  if (!last) return "draft";
  return TRANSITION_TARGET[last.eventType as TransitionalEventType];
}

/** Event types the UI should offer from a given (projected) status. */
export function appendableEventTypes(status: DecisionStatus): readonly DecisionEventType[] {
  if (isTerminal(status)) return TERMINAL_ALLOWED_EVENT_TYPES;
  return USER_APPENDABLE_EVENT_TYPES;
}
