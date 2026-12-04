import {
  type ActorKind,
  type DecisionEventType,
  type DecisionRelationType,
  type DecisionStatus,
  type DecisionType,
  type EvidenceKind,
  isTerminal,
  latestRevalidation,
  type ParticipantRole,
  resolveRetractedIds,
  type WorkUnitKind,
} from "@dex/core";
import type { createClient } from "@/lib/supabase/server";

// Read-side helpers shared by the timeline, the detail view and the Server Actions.
// Everything goes through Supabase JS (HTTP) with the caller's session, so RLS is the
// authorization boundary — these helpers never widen it.
//
// No generated database types yet (`supabase gen types` lands with the API work), so
// rows are shaped here and cast at the query boundary.

export type Db = Awaited<ReturnType<typeof createClient>>;

export interface WorkspaceRow {
  id: string;
  slug: string;
  name: string;
}

export interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  work_unit_kind: WorkUnitKind;
}

export interface DecisionRow {
  id: string;
  number: number;
  title: string;
  statement: string | null;
  context: string | null;
  decision_type: DecisionType;
  status: DecisionStatus;
  tags: string[];
  review_by: string | null;
  merged_into_id: string | null;
  project_id: string;
  workspace_id: string;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  captured_via: string;
  work_unit_kind: WorkUnitKind | null;
  work_unit_ref: string | null;
  work_unit_verified_by: string | null;
}

export const DECISION_COLUMNS =
  "id, number, title, statement, context, decision_type, status, tags, review_by, merged_into_id, project_id, workspace_id, decided_at, created_at, updated_at, captured_via, work_unit_kind, work_unit_ref, work_unit_verified_by";

/**
 * The columns any retraction-aware pass needs. Kept narrower than `EventRow` so views that
 * load a lighter projection (the timeline's pulse rows) can apply the same rules.
 */
export interface RetractableEvent {
  id: string;
  event_type: DecisionEventType;
  occurred_at: string;
  recorded_at: string;
  seq: number;
  retracts_event_id: string | null;
}

export interface EventRow {
  id: string;
  decision_id: string;
  seq: number;
  event_type: DecisionEventType;
  body: string | null;
  payload: Record<string, unknown>;
  retracts_event_id: string | null;
  occurred_at: string;
  recorded_at: string;
  actor_kind: ActorKind;
  actor_user_id: string | null;
  actor_agent: string | null;
}

export const EVENT_COLUMNS =
  "id, decision_id, seq, event_type, body, payload, retracts_event_id, occurred_at, recorded_at, actor_kind, actor_user_id, actor_agent";

export interface EvidenceRow {
  id: string;
  decision_id: string;
  event_id: string | null;
  kind: EvidenceKind;
  provider: string | null;
  external_ref: string | null;
  url: string | null;
  title: string | null;
  excerpt: string | null;
  occurred_at: string | null;
  created_at: string;
}

export const EVIDENCE_COLUMNS =
  "id, decision_id, event_id, kind, provider, external_ref, url, title, excerpt, occurred_at, created_at";

export interface RelationRow {
  id: string;
  from_decision_id: string;
  to_decision_id: string;
  relation_type: DecisionRelationType;
  note: string | null;
}

export const RELATION_COLUMNS = "id, from_decision_id, to_decision_id, relation_type, note";

export interface ParticipantRow {
  id: string;
  user_id: string | null;
  external_party_id: string | null;
  display_name: string | null;
  role: ParticipantRole;
}

export const PARTICIPANT_COLUMNS = "id, user_id, external_party_id, display_name, role";

export async function getWorkspaceBySlug(db: Db, slug: string): Promise<WorkspaceRow | null> {
  const { data } = await db
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", slug)
    .maybeSingle();
  return (data as WorkspaceRow | null) ?? null;
}

export async function getProject(
  db: Db,
  workspaceId: string,
  slug: string,
): Promise<ProjectRow | null> {
  const { data } = await db
    .from("project")
    .select("id, slug, name, work_unit_kind")
    .eq("workspace_id", workspaceId)
    .eq("slug", slug)
    .maybeSingle();
  return (data as ProjectRow | null) ?? null;
}

export async function getDecisionByNumber(
  db: Db,
  workspaceId: string,
  decisionNumber: number,
): Promise<DecisionRow | null> {
  const { data } = await db
    .from("decision")
    .select(DECISION_COLUMNS)
    .eq("workspace_id", workspaceId)
    .eq("number", decisionNumber)
    .maybeSingle();
  return (data as DecisionRow | null) ?? null;
}

export async function getDecisionById(db: Db, id: string): Promise<DecisionRow | null> {
  const { data } = await db.from("decision").select(DECISION_COLUMNS).eq("id", id).maybeSingle();
  return (data as DecisionRow | null) ?? null;
}

/** The three columns that order a timeline; narrow selects satisfy this too. */
export interface EventOrder {
  occurred_at: string;
  recorded_at: string;
  seq: number;
}

/** Thread order: real-world time first, registration time as tie-breaker (DESIGN §4.1). */
export function sortEventsForThread<T extends EventOrder>(events: readonly T[]): T[] {
  return [...events].sort(
    (a, b) =>
      Date.parse(a.occurred_at) - Date.parse(b.occurred_at) ||
      Date.parse(a.recorded_at) - Date.parse(b.recorded_at) ||
      a.seq - b.seq,
  );
}

export function latestEvent<T extends EventOrder>(events: readonly T[]): T | undefined {
  return sortEventsForThread(events).at(-1);
}

/**
 * Ids of events effectively retracted (rendered struck through). Delegates to @dex/core
 * so the thread agrees with the projection: retracting a retraction reinstates its
 * target, and a naive pass would strike an event the header says is in force.
 */
export function retractedEventIds(events: readonly RetractableEvent[]): Set<string> {
  return resolveRetractedIds(
    events.map((e) => ({
      id: e.id,
      eventType: e.event_type,
      occurredAt: e.occurred_at,
      recordedAt: e.recorded_at,
      seq: e.seq,
      retractsEventId: e.retracts_event_id,
    })),
  );
}

/**
 * When a decision was last revalidated, ignoring retracted revalidations. Feeds the review
 * overlay (`isReviewOverdue`), which every view has to answer the same way.
 */
export function revalidatedAt(events: readonly RetractableEvent[]): string | null {
  const retracted = retractedEventIds(events);
  return latestRevalidation(
    events
      .filter((event) => !retracted.has(event.id))
      .map((event) => ({ eventType: event.event_type, occurredAt: event.occurred_at })),
  );
}

export interface CurrentPointer {
  /** `current`: a live decision replaced this one. `dead_end`: the chain ends terminal. */
  kind: "current" | "dead_end";
  number: number;
  title: string;
  status: DecisionStatus;
  /**
   * The first hop out of the record being displayed — the relation actually written in the
   * log — and how it was recorded. Naming the end of the chain with the verb of the first
   * hop claimed relations that never happened ("superseded by" the record it was merged
   * into, two hops away).
   */
  via: { number: number; how: "superseded" | "merged" } | null;
  /** Hops walked to reach the pointer. Greater than one means `via` is not the pointer. */
  hops: number;
}

/**
 * Walk the supersede/merge chain until the first non-terminal decision (DESIGN §4.6).
 * Returns null when the decision is terminal but nothing points forward (e.g. a
 * `reverted` decision with no successor).
 */
export async function resolveCurrentDecision(
  db: Db,
  decision: DecisionRow,
): Promise<CurrentPointer | null> {
  let node = decision;
  let last: DecisionRow | null = null;
  let via: CurrentPointer["via"] = null;
  let hops = 0;

  for (let hop = 0; hop < 20; hop += 1) {
    let nextId: string | null = node.merged_into_id;
    let how: "superseded" | "merged" = "merged";

    // Any terminal status, not just `superseded`: `supersede_decision` records lineage
    // towards an already-terminal record WITHOUT re-transitioning it (migration 0007,
    // DESIGN §4.6), so a `reverted` decision can have a live successor. Testing for
    // `superseded` alone told those readers "nothing replaces it" while the relations rail
    // on the same page named the successor.
    if (!nextId && isTerminal(node.status)) {
      const { data } = await db
        .from("decision_relation")
        .select("from_decision_id")
        .eq("to_decision_id", node.id)
        .eq("relation_type", "supersedes")
        // Nothing forbids two successors; without an order the winner was whatever the
        // planner returned first, so the banner could change between two identical loads.
        .order("created_at")
        .order("from_decision_id")
        .limit(1)
        .maybeSingle();
      nextId = (data as { from_decision_id: string } | null)?.from_decision_id ?? null;
      how = "superseded";
    }

    if (!nextId) break;

    const next = await getDecisionById(db, nextId);
    if (!next) break;

    node = next;
    last = next;
    hops += 1;
    if (!via) via = { number: next.number, how };
    if (!isTerminal(next.status)) {
      return {
        kind: "current",
        number: next.number,
        title: next.title,
        status: next.status,
        via,
        hops,
      };
    }
  }

  if (!last) return null;
  return {
    kind: "dead_end",
    number: last.number,
    title: last.title,
    status: last.status,
    via,
    hops,
  };
}

/** Display names for the user ids referenced by events and participants. */
export async function getProfileNames(
  db: Db,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const { data } = await db.from("user_profile").select("id, display_name").in("id", unique);
  const rows = (data ?? []) as { id: string; display_name: string }[];
  return new Map(rows.map((row) => [row.id, row.display_name]));
}

/** Author of an event as one readable string. */
export function actorName(event: EventRow, profiles: Map<string, string>): string {
  if (event.actor_kind === "system") return "system";
  if (event.actor_kind === "agent") return event.actor_agent ?? "agent";
  return (event.actor_user_id ? profiles.get(event.actor_user_id) : undefined) ?? "unknown";
}

/**
 * PostgREST parses filter values from the query string: a comma or a parenthesis inside
 * an `ilike` pattern would be read as syntax. Search text is sanitized, never escaped.
 */
export function sanitizeSearch(input: string): string {
  return input.replace(/[,()\\]/g, " ").trim();
}
