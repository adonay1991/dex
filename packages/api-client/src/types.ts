import type {
  ActorKind,
  DecisionEventType,
  DecisionRelationType,
  DecisionStatus,
  DecisionType,
  EvidenceKind,
  ParticipantRole,
  TokenKind,
  TokenScope,
  WorkspaceRole,
  WorkUnitKind,
} from "@dex/core";

// Wire types of /api/v1. Fields the contract guarantees are required; everything the
// server may or may not send is optional, so a leaner API response never breaks the
// client (the CLI renders defensively).

export interface MeUser {
  id: string;
  displayName: string;
}

export interface WorkspaceSummary {
  id: string;
  slug: string;
  name: string;
  role: WorkspaceRole;
}

export interface MeResponse {
  user: MeUser;
  tokenKind: TokenKind;
  scopes: TokenScope[];
  workspaces: WorkspaceSummary[];
}

export interface ProjectSummary {
  id: string;
  slug: string;
  name: string;
  /** What identifies a unit of work in this project. Absent from servers before C7. */
  workUnitKind?: WorkUnitKind;
}

export interface ParticipantInput {
  displayName: string;
  role?: ParticipantRole;
}

export interface CreateDecisionInput {
  workspaceSlug: string;
  projectSlug?: string;
  title: string;
  statement?: string;
  context?: string;
  decisionType?: DecisionType;
  /** `draft` for agent captures, `decided` when a human states it explicitly. */
  initialStatus?: "draft" | "decided";
  /** Backdating: ISO 8601 instant of when the decision was actually taken. */
  occurredAt?: string;
  /** ISO date (YYYY-MM-DD). Required by the contract when decisionType is `workaround`. */
  reviewBy?: string;
  tags?: string[];
  participants?: ParticipantInput[];
  /** Raw evidence refs (PR#, SHA, AB#, URL…), parsed server-side. */
  links?: string[];
  /** Unit of work as typed (`284996`, `AB#284996`, `login-rate-limit`). */
  workUnit?: string;
  /** Current git branch; the server infers the unit of work from it when none is typed. */
  branch?: string;
  /** The caller checked that the unit of work exists. */
  workUnitVerified?: boolean;
}

export interface WorkUnitRecord {
  kind: WorkUnitKind;
  ref: string;
  /** `agent:<name>` or `user:<uuid>`; null when nobody checked the reference. */
  verifiedBy: string | null;
}

export interface SetWorkUnitInput {
  workUnit: string;
  workUnitVerified?: boolean;
}

export interface SetWorkUnitResult {
  /** Read back from the stored row: the database decides the kind and who verified it. */
  workUnit: { kind: WorkUnitKind; ref: string; verified: boolean; verifiedBy?: string | null };
}

/** How the unit of work of a new decision was obtained. */
export interface CreatedWorkUnit {
  kind: WorkUnitKind;
  ref: string;
  source: "typed" | "branch";
}

export interface CreatedDecision {
  id: string;
  number: number;
  ref: string;
  url: string;
  status: DecisionStatus;
  title: string;
  /** Null when the decision was recorded without one (it stays a draft until it gets one). */
  workUnit?: CreatedWorkUnit | null;
}

export interface DecisionListItem {
  id: string;
  ref: string;
  title: string;
  status: DecisionStatus;
  decisionType: DecisionType;
  projectSlug: string | null;
  updatedAt: string;
}

export interface ListDecisionsParams {
  workspace: string;
  project?: string;
  status?: string;
  type?: string;
  q?: string;
  limit?: number;
}

/** Full record returned by `GET /decisions/:ref`. Only identity fields are guaranteed. */
export interface DecisionRecord {
  id: string;
  ref: string;
  title: string;
  status: DecisionStatus;
  number?: number;
  url?: string;
  statement?: string | null;
  context?: string | null;
  decisionType?: DecisionType;
  projectSlug?: string | null;
  workspaceSlug?: string | null;
  reviewBy?: string | null;
  tags?: string[];
  occurredAt?: string | null;
  decidedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  mergedIntoRef?: string | null;
  workUnit?: WorkUnitRecord | null;
}

export interface DecisionEventRecord {
  id: string;
  seq: number;
  eventType: DecisionEventType;
  body?: string | null;
  occurredAt: string;
  recordedAt?: string;
  retractsEventId?: string | null;
  actorKind?: ActorKind;
  actorName?: string | null;
}

export interface EvidenceRecord {
  id: string;
  kind: EvidenceKind;
  provider?: string | null;
  externalRef?: string | null;
  url?: string | null;
  excerpt?: string | null;
  occurredAt?: string | null;
}

export interface RelationRecord {
  id?: string;
  relationType: DecisionRelationType;
  /** Direction as seen from the decision being shown. */
  direction?: "outgoing" | "incoming";
  targetId?: string;
  targetRef?: string;
  targetTitle?: string | null;
  note?: string | null;
}

export interface DecisionDetail {
  decision: DecisionRecord;
  events: DecisionEventRecord[];
  evidence: EvidenceRecord[];
  relations: RelationRecord[];
}

export interface AppendEventInput {
  eventType: DecisionEventType;
  body?: string;
  occurredAt?: string;
  retractsEventId?: string;
  reviewBy?: string;
  links?: string[];
}

export interface CreatedEvent {
  id: string;
  seq: number;
  eventType: DecisionEventType;
}

/** Exactly one of `ref` (parsed server-side) or `excerpt` (verbatim chat/meeting text). */
export interface AddEvidenceInput {
  ref?: string;
  excerpt?: string;
}

export interface CreatedEvidence {
  id: string;
  kind?: EvidenceKind;
  externalRef?: string | null;
  url?: string | null;
}

export interface SupersedeInput {
  predecessorRef: string;
  note?: string;
}

export interface SupersedeResult {
  predecessor?: { id?: string; ref?: string; status?: DecisionStatus };
  relation?: { id?: string; relationType?: DecisionRelationType };
}

export interface SearchResult {
  id: string;
  ref: string;
  title: string;
  status: DecisionStatus;
  rank?: number;
  projectSlug?: string | null;
}

/**
 * One row of `GET /health`. The shape is declared here, not imported from the app: this
 * package does not depend on `apps/web` (and must not — the app pulls in React and
 * server-only modules). Same rule as every other response in this file.
 */
export interface HealthRow {
  id: string;
  number: number;
  title: string;
  status: DecisionStatus;
  decisionType: DecisionType;
  reviewBy: string | null;
  /** Why the row is here, when the section has something to say (a consequence body). */
  detail?: string;
  /** Days since the event that put the row here; absent when there is none. */
  ageDays?: number;
}

export interface HealthConflict {
  a: HealthRow;
  b: HealthRow;
  note: string | null;
}

export interface HealthReport {
  overdue: HealthRow[];
  challenged: HealthRow[];
  consequences: HealthRow[];
  noEvidence: HealthRow[];
  conflicts: HealthConflict[];
  staleAgreements: HealthRow[];
}

export type ExportFormat = "jsonl" | "markdown";

export interface MutationOptions {
  /** Sent as `Idempotency-Key`. The CLI always sets one. */
  idempotencyKey?: string;
}
