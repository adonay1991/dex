import { decisionPath, formatDecisionRef } from "@dex/core";
import { appUrl } from "@/lib/app-url";
import type { DecisionRow } from "./resolve";

// snake_case rows in, camelCase JSON out. The wire shape is the contract the CLI is
// written against, so it lives in exactly one place.

export function decisionUrl(workspaceSlug: string, number: number): string {
  const base = appUrl();
  return `${base}${decisionPath(workspaceSlug, number)}`;
}

export interface EventRow {
  id: string;
  seq: number;
  event_type: string;
  body: string | null;
  payload: Record<string, unknown>;
  occurred_at: string;
  recorded_at: string;
  actor_kind: string;
  actor_agent: string | null;
  retracts_event_id: string | null;
}

export interface EvidenceRow {
  id: string;
  decision_id: string;
  event_id: string | null;
  kind: string;
  provider: string | null;
  external_ref: string | null;
  url: string | null;
  title: string | null;
  excerpt: string | null;
  occurred_at: string | null;
  created_at: string;
}

export const EVENT_COLUMNS =
  "id, seq, event_type, body, payload, occurred_at, recorded_at, actor_kind, actor_agent, retracts_event_id";
export const EVIDENCE_COLUMNS =
  "id, decision_id, event_id, kind, provider, external_ref, url, title, excerpt, occurred_at, created_at";

export function serializeDecision(
  row: DecisionRow,
  workspaceSlug: string,
  projectSlug: string | null,
) {
  return {
    id: row.id,
    ref: formatDecisionRef(row.number),
    number: row.number,
    url: decisionUrl(workspaceSlug, row.number),
    workspaceId: row.workspace_id,
    workspaceSlug,
    projectId: row.project_id,
    projectSlug,
    title: row.title,
    statement: row.statement,
    context: row.context,
    decisionType: row.decision_type,
    tags: row.tags,
    reviewBy: row.review_by,
    status: row.status,
    statusChangedAt: row.status_changed_at,
    decidedAt: row.decided_at,
    mergedIntoId: row.merged_into_id,
    capturedVia: row.captured_via,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    workUnit: row.work_unit_ref
      ? { kind: row.work_unit_kind, ref: row.work_unit_ref, verifiedBy: row.work_unit_verified_by }
      : null,
  };
}

export function serializeEvent(row: EventRow) {
  return {
    id: row.id,
    seq: row.seq,
    eventType: row.event_type,
    body: row.body,
    payload: row.payload,
    occurredAt: row.occurred_at,
    recordedAt: row.recorded_at,
    actorKind: row.actor_kind,
    actorAgent: row.actor_agent,
    retractsEventId: row.retracts_event_id,
  };
}

export function serializeEvidence(row: EvidenceRow) {
  return {
    id: row.id,
    eventId: row.event_id,
    kind: row.kind,
    provider: row.provider,
    externalRef: row.external_ref,
    url: row.url,
    title: row.title,
    excerpt: row.excerpt,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

/** Timeline order (DESIGN §4.1): real-world time first, insertion order only as tie-break. */
export function byTimeline(a: EventRow, b: EventRow): number {
  return (
    Date.parse(a.occurred_at) - Date.parse(b.occurred_at) ||
    Date.parse(a.recorded_at) - Date.parse(b.recorded_at) ||
    a.seq - b.seq
  );
}
