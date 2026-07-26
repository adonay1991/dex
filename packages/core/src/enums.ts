import { z } from "zod";

// Canonical contract (docs/design/DESIGN.md §3). This file is the single source of
// truth for every enum: Postgres enums, API validation, CLI and extraction schemas
// are all derived from — or checked against — these arrays.

export const WORKSPACE_ROLES = ["owner", "admin", "member", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];
export const workspaceRoleSchema = z.enum(WORKSPACE_ROLES);

export const DECISION_TYPES = [
  "architecture",
  "product",
  "agreement",
  "workaround",
  "process",
  "other",
] as const;
export type DecisionType = (typeof DECISION_TYPES)[number];
export const decisionTypeSchema = z.enum(DECISION_TYPES);

export const DECISION_STATUSES = [
  "draft",
  "decided",
  "challenged",
  "superseded",
  "reverted",
  "merged",
] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];
export const decisionStatusSchema = z.enum(DECISION_STATUSES);

// `merged` is applied by the merge RPC (redirect model), never derived from events.
export const TERMINAL_STATUSES = [
  "superseded",
  "reverted",
  "merged",
] as const satisfies readonly DecisionStatus[];
export type TerminalStatus = (typeof TERMINAL_STATUSES)[number];

export const DECISION_EVENT_TYPES = [
  "proposed",
  "decided",
  "clarified",
  "noted",
  "implemented",
  "consequence_observed",
  "challenged",
  "reaffirmed",
  "superseded",
  "reverted",
  "retracted",
  "review_extended",
  "review_due",
] as const;
export type DecisionEventType = (typeof DECISION_EVENT_TYPES)[number];
export const decisionEventTypeSchema = z.enum(DECISION_EVENT_TYPES);

// Derived overlays are UI/query concepts, never stored statuses (DESIGN §3).
export const DERIVED_OVERLAYS = ["review_overdue", "no_evidence"] as const;
export type DerivedOverlay = (typeof DERIVED_OVERLAYS)[number];

// Contract: default participant role is `consulted`, never `decider` (critique fix).
export const PARTICIPANT_ROLES = ["decider", "consulted", "informed", "affected"] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
export const participantRoleSchema = z.enum(PARTICIPANT_ROLES);
export const DEFAULT_PARTICIPANT_ROLE = "consulted" satisfies ParticipantRole;

export const EVIDENCE_KINDS = [
  "commit",
  "pull_request",
  "work_item",
  "chat_excerpt",
  "meeting",
  "url",
  "document",
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
export const evidenceKindSchema = z.enum(EVIDENCE_KINDS);

export const DECISION_RELATION_TYPES = [
  "supersedes",
  "depends_on",
  "conflicts_with",
  "reinstates",
] as const;
export type DecisionRelationType = (typeof DECISION_RELATION_TYPES)[number];
export const decisionRelationTypeSchema = z.enum(DECISION_RELATION_TYPES);

export const ACTOR_KINDS = ["user", "agent", "system"] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];
export const actorKindSchema = z.enum(ACTOR_KINDS);

export const CAPTURE_CHANNELS = ["cli", "dashboard", "extraction", "api"] as const;
export type CaptureChannel = (typeof CAPTURE_CHANNELS)[number];
export const captureChannelSchema = z.enum(CAPTURE_CHANNELS);

export const CAPTURE_SOURCE_KINDS = [
  "chat_paste",
  "meeting_notes",
  "agent_session",
  "document",
] as const;
export type CaptureSourceKind = (typeof CAPTURE_SOURCE_KINDS)[number];
export const captureSourceKindSchema = z.enum(CAPTURE_SOURCE_KINDS);

export const CANDIDATE_STATUSES = [
  "pending",
  "accepted",
  "merged",
  "discarded",
  "expired",
] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];
export const candidateStatusSchema = z.enum(CANDIDATE_STATUSES);

export const TOKEN_SCOPES = [
  "decisions:read",
  "decisions:write",
  "capture",
  "extract:run",
] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];
export const tokenScopeSchema = z.enum(TOKEN_SCOPES);
