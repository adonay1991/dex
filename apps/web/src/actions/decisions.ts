"use server";

import {
  type DecisionStatus,
  type DecisionType,
  decisionCreateInputSchema,
  decisionPath,
  type EvidenceKind,
  eventAppendInputSchema,
  formatDecisionRef,
  normalizeWorkUnit,
  parseDecisionRef,
  parseEvidenceRef,
  type WorkUnitKind,
} from "@dex/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { getRequestDictionary } from "@/i18n/server";
import { appUrl } from "@/lib/app-url";
import { type Db, getProject, getWorkspaceBySlug } from "@/lib/decisions";
import { createClient } from "@/lib/supabase/server";

// Every dashboard mutation lives here (DESIGN §7): Zod schema from @dex/core → Supabase
// JS with the caller's session → revalidatePath. Server-managed columns (number, status,
// seq, recorded_at, actor_user_id, created_by) are never sent: triggers and column grants
// own them, and sending them is a permission error.
//
// Everything these return is read by a human on a page that is already translated, so the
// copy comes from the dictionary for the language of the request (i18n/server.ts) rather
// than from literals here. What gets written to the database — the body of a system event,
// the title of a meeting — is not copy and stays in one language; see record.actions.

type ActionCopy = Dictionary["record"]["actions"];

export interface ActionState {
  ok?: boolean;
  error?: string;
  /** Non-fatal problems: the decision was created but a side write failed. */
  warning?: string;
  message?: string;
  /** "DEC-141" — set when an action created or targeted a decision. */
  ref?: string;
  path?: string;
  url?: string;
}

interface PostgrestErrorLike {
  code?: string;
  message: string;
}

function text(formData: FormData, key: string): string | undefined {
  const raw = formData.get(key);
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed === "" ? undefined : trimmed;
}

function lines(formData: FormData, key: string): string[] {
  return (text(formData, key) ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function commaList(formData: FormData, key: string): string[] {
  return (text(formData, key) ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** `<input type="date">` → an instant the contract accepts (offset-aware ISO 8601). */
function dateToInstant(date: string | undefined): string | undefined {
  if (!date) return undefined;
  const parsed = new Date(`${date}T12:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

// The issue text itself comes from the schemas in @dex/core, which are shared with the CLI
// and are still English-only: `fallback` is the one part of it this app owns.
/**
 * The first thing wrong, said in the reader's language. Schema messages come from
 * @dex/core in English (the package is shared with the API and the CLI, so it carries no
 * dictionary); they are translated here, and anything unmapped is shown as core wrote it.
 */
function firstIssue(
  error: { issues: readonly { message: string }[] },
  fallback: string,
  schema: Record<string, string> = {},
): string {
  const message = error.issues[0]?.message;
  if (!message) return fallback;
  return schema[message] ?? message;
}

function friendly(
  error: PostgrestErrorLike | null | undefined,
  fallback: string,
  t: ActionCopy["errors"],
): string {
  if (!error) return fallback;
  if (error.code === "42501") return t.memberAccess;
  if (error.code === "23502" && error.message.includes("created_by")) {
    return t.createdByMigration;
  }
  // The unit-of-work guard speaks English from the database; the person reads their language.
  if (
    error.code === "23514" &&
    error.message.startsWith("an accepted decision needs a unit of work")
  ) {
    return t.workUnitNeededToAccept;
  }
  return error.message;
}

function absoluteUrl(path: string): string {
  const base = appUrl();
  return `${base}${path}`;
}

interface EvidenceBase {
  workspace_id: string;
  decision_id: string;
  event_id?: string;
}

/**
 * One smart input for every evidence shape (DESIGN §6): a PR/commit/work-item ref, a URL
 * or `meeting:YYYY-MM-DD` becomes typed evidence; anything else is kept verbatim as a
 * chat excerpt rather than dropped. Short refs (`#470`, bare SHA) carry
 * `needsProjectContext` — stored as-is until repo hydration lands (F2).
 */
function evidenceInsertFor(raw: string, base: EvidenceBase): Record<string, unknown> {
  const parsed = parseEvidenceRef(raw);
  if (!parsed) return { ...base, kind: "chat_excerpt" satisfies EvidenceKind, excerpt: raw };

  const row: Record<string, unknown> = { ...base, kind: parsed.kind };
  if (parsed.provider) row.provider = parsed.provider;
  if (parsed.externalRef) row.external_ref = parsed.externalRef;
  if (parsed.url) row.url = parsed.url;
  if (parsed.occurredAt) {
    row.occurred_at = `${parsed.occurredAt}T12:00:00.000Z`;
    row.title = `Meeting ${parsed.occurredAt}`;
  }
  return row;
}

interface DecisionContext {
  id: string;
  number: number;
  workspaceId: string;
  projectId: string;
  decisionType: DecisionType;
  status: DecisionStatus;
  workUnitRef: string | null;
  wsSlug: string | null;
  projectSlug: string | null;
}

async function loadContext(db: Db, decisionId: string): Promise<DecisionContext | null> {
  const { data } = await db
    .from("decision")
    .select("id, number, workspace_id, project_id, decision_type, status, work_unit_ref")
    .eq("id", decisionId)
    .maybeSingle();
  const decision = data as {
    id: string;
    number: number;
    workspace_id: string;
    project_id: string;
    decision_type: DecisionType;
    status: DecisionStatus;
    work_unit_ref: string | null;
  } | null;
  if (!decision) return null;

  const [workspace, project] = await Promise.all([
    db.from("workspace").select("slug").eq("id", decision.workspace_id).maybeSingle(),
    db.from("project").select("slug").eq("id", decision.project_id).maybeSingle(),
  ]);

  return {
    id: decision.id,
    number: decision.number,
    workspaceId: decision.workspace_id,
    projectId: decision.project_id,
    decisionType: decision.decision_type,
    status: decision.status,
    workUnitRef: decision.work_unit_ref,
    wsSlug: (workspace.data as { slug: string } | null)?.slug ?? null,
    projectSlug: (project.data as { slug: string } | null)?.slug ?? null,
  };
}

function revalidateDecision(ctx: DecisionContext): void {
  if (!ctx.wsSlug) return;
  revalidatePath(decisionPath(ctx.wsSlug, ctx.number));
  if (ctx.projectSlug) revalidatePath(`/${ctx.wsSlug}/${ctx.projectSlug}`);
}

/**
 * The kind of unit of work of a project. A plain lookup by id: embedding the project from
 * the decision would go through a composite foreign key, which PostgREST answers with
 * PGRST200 (see lib/embeds.ts).
 */
async function projectKindOf(db: Db, projectId: string): Promise<WorkUnitKind | null> {
  const { data } = await db
    .from("project")
    .select("work_unit_kind")
    .eq("id", projectId)
    .maybeSingle();
  return (data as { work_unit_kind: WorkUnitKind } | null)?.work_unit_kind ?? null;
}

async function requireSession(db: Db): Promise<string | null> {
  const {
    data: { user },
  } = await db.auth.getUser();
  return user?.id ?? null;
}

// ---------------------------------------------------------------- create

export async function createDecision(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const wsSlug = text(formData, "ws");
  if (!wsSlug) return { error: t.errors.workspaceMissing };

  const parsed = decisionCreateInputSchema.safeParse({
    title: text(formData, "title"),
    projectSlug: text(formData, "projectSlug"),
    statement: text(formData, "statement"),
    context: text(formData, "context"),
    decisionType: text(formData, "decisionType") ?? "other",
    initialStatus: text(formData, "initialStatus") ?? "draft",
    occurredAt: dateToInstant(text(formData, "occurredAt")),
    reviewBy: text(formData, "reviewBy"),
    tags: commaList(formData, "tags"),
    participants: commaList(formData, "participants").map((displayName) => ({ displayName })),
    links: lines(formData, "links"),
    workUnit: text(formData, "workUnit"),
  });
  if (!parsed.success)
    return { error: firstIssue(parsed.error, t.errors.invalidInput, t.errors.schema) };
  const input = parsed.data;
  if (!input.projectSlug) return { error: t.errors.pickProject };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.create };

  const workspace = await getWorkspaceBySlug(db, wsSlug);
  if (!workspace) return { error: t.errors.workspaceNotFound };
  const project = await getProject(db, workspace.id, input.projectSlug);
  if (!project) return { error: t.errors.projectNotFound(input.projectSlug) };

  // Unit of work (proposal 2026-12-03, C7): required to file as decided. Checked before the
  // insert — the database refuses the acceptance too, but only after the row exists, which
  // would leave a draft behind that the person never asked for.
  let workUnitRef: string | null = null;
  if (input.workUnit) {
    workUnitRef = normalizeWorkUnit(project.work_unit_kind, input.workUnit);
    if (!workUnitRef) return { error: t.errors.workUnitInvalid(project.work_unit_kind) };
  }
  if (input.initialStatus === "decided" && !workUnitRef) {
    return { error: t.errors.workUnitRequired(project.work_unit_kind) };
  }

  const insert: Record<string, unknown> = {
    workspace_id: workspace.id,
    project_id: project.id,
    title: input.title,
    decision_type: input.decisionType,
    tags: input.tags,
    captured_via: "dashboard",
    work_unit_ref: workUnitRef,
  };
  if (input.statement) insert.statement = input.statement;
  if (input.context) insert.context = input.context;
  if (input.reviewBy) insert.review_by = input.reviewBy;

  const { data, error } = await db.from("decision").insert(insert).select("id, number").single();
  const created = data as { id: string; number: number } | null;
  if (error || !created) {
    return { error: friendly(error, t.errors.createDecision, t.errors) };
  }

  const warnings: string[] = [];

  // Status is a projection of the log: the decision only becomes `decided` because this
  // event exists (`proposed` keeps it a draft).
  const eventInsert: Record<string, unknown> = {
    decision_id: created.id,
    workspace_id: workspace.id,
    event_type: input.initialStatus === "decided" ? "decided" : "proposed",
    actor_kind: "user",
  };
  if (input.occurredAt) eventInsert.occurred_at = input.occurredAt;
  const { error: eventError } = await db.from("decision_event").insert(eventInsert);
  if (eventError) warnings.push(friendly(eventError, t.warnings.initialEvent, t.errors));

  if (input.links.length > 0) {
    const { error: evidenceError } = await db
      .from("evidence")
      .insert(
        input.links.map((raw) =>
          evidenceInsertFor(raw, { workspace_id: workspace.id, decision_id: created.id }),
        ),
      );
    if (evidenceError) warnings.push(friendly(evidenceError, t.warnings.evidence, t.errors));
  }

  const participants = input.participants
    .filter((participant) => participant.userId || participant.displayName)
    .map((participant) => {
      const row: Record<string, unknown> = {
        decision_id: created.id,
        workspace_id: workspace.id,
        role: participant.role,
      };
      if (participant.userId) row.user_id = participant.userId;
      if (participant.displayName) row.display_name = participant.displayName;
      return row;
    });
  if (participants.length > 0) {
    const { error: participantError } = await db.from("decision_participant").insert(participants);
    if (participantError) {
      warnings.push(friendly(participantError, t.warnings.participants, t.errors));
    }
  }

  const path = decisionPath(wsSlug, created.number);
  revalidatePath(`/${wsSlug}/${input.projectSlug}`);
  revalidatePath(path);

  return {
    ok: true,
    ref: formatDecisionRef(created.number),
    path,
    url: absoluteUrl(path),
    warning: warnings.length > 0 ? warnings.join(" · ") : undefined,
  };
}

// ---------------------------------------------------------------- thread

export async function appendEvent(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: t.errors.decisionMissing };

  const parsed = eventAppendInputSchema.safeParse({
    eventType: text(formData, "eventType"),
    body: text(formData, "body"),
    occurredAt: dateToInstant(text(formData, "occurredAt")),
    retractsEventId: text(formData, "retractsEventId"),
    reviewBy: text(formData, "reviewBy"),
    links: lines(formData, "links"),
  });
  if (!parsed.success)
    return { error: firstIssue(parsed.error, t.errors.invalidInput, t.errors.schema) };
  const input = parsed.data;

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.append };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: t.errors.decisionNotFound };

  // "Extend" moves the review date and leaves the trace of having moved it.
  if (input.eventType === "review_extended" && input.reviewBy) {
    const { error } = await db
      .from("decision")
      .update({ review_by: input.reviewBy })
      .eq("id", decisionId);
    if (error) return { error: friendly(error, t.errors.extendReview, t.errors) };
  }

  const insert: Record<string, unknown> = {
    decision_id: decisionId,
    workspace_id: ctx.workspaceId,
    event_type: input.eventType,
    actor_kind: "user",
  };
  if (input.body) insert.body = input.body;
  if (input.occurredAt) insert.occurred_at = input.occurredAt;
  if (input.retractsEventId) insert.retracts_event_id = input.retractsEventId;
  if (input.reviewBy) insert.payload = { review_by: input.reviewBy };

  const { data, error } = await db.from("decision_event").insert(insert).select("id").single();
  const event = data as { id: string } | null;
  if (error || !event) return { error: friendly(error, t.errors.appendEvent, t.errors) };

  const warnings: string[] = [];
  if (input.links.length > 0) {
    const { error: evidenceError } = await db.from("evidence").insert(
      input.links.map((raw) =>
        evidenceInsertFor(raw, {
          workspace_id: ctx.workspaceId,
          decision_id: decisionId,
          event_id: event.id,
        }),
      ),
    );
    if (evidenceError) warnings.push(friendly(evidenceError, t.warnings.evidence, t.errors));
  }

  revalidateDecision(ctx);
  return {
    ok: true,
    message: t.done.eventAdded,
    warning: warnings.length > 0 ? warnings.join(" · ") : undefined,
  };
}

// ---------------------------------------------------------------- evidence

export async function attachEvidence(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const decisionId = text(formData, "decisionId");
  const raw = text(formData, "evidence");
  if (!decisionId) return { error: t.errors.decisionMissing };
  if (!raw) return { error: t.errors.evidenceMissing };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.evidence };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: t.errors.decisionNotFound };

  const eventId = text(formData, "eventId");
  const base: EvidenceBase = { workspace_id: ctx.workspaceId, decision_id: decisionId };
  if (eventId) base.event_id = eventId;

  const { error } = await db.from("evidence").insert(evidenceInsertFor(raw, base));
  if (error) return { error: friendly(error, t.errors.attachEvidence, t.errors) };

  revalidateDecision(ctx);
  return { ok: true, message: t.done.evidenceAttached };
}

// ---------------------------------------------------------------- header

export async function updateDecisionHeader(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: t.errors.decisionMissing };

  // The create schema already carries the header contract (lengths + the workaround
  // rule "temporary debt needs a review date"); only its header fields are used here.
  const parsed = decisionCreateInputSchema.safeParse({
    title: text(formData, "title"),
    statement: text(formData, "statement"),
    context: text(formData, "context"),
    decisionType: text(formData, "decisionType") ?? "other",
    reviewBy: text(formData, "reviewBy"),
    tags: commaList(formData, "tags"),
    workUnit: text(formData, "workUnit"),
  });
  if (!parsed.success)
    return { error: firstIssue(parsed.error, t.errors.invalidInput, t.errors.schema) };
  const input = parsed.data;

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.edit };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: t.errors.decisionNotFound };

  // The unit of work is only touched when it changed. An unchanged one is not re-validated:
  // the decision keeps the kind it was recorded with even if the project's kind moved on, and
  // re-reading it against the new kind would block every unrelated edit of the header.
  const header: Record<string, unknown> = {
    title: input.title,
    statement: input.statement ?? null,
    context: input.context ?? null,
    decision_type: input.decisionType,
    tags: input.tags,
    review_by: input.reviewBy ?? null,
  };
  const typedUnit = input.workUnit?.trim() || null;
  if (typedUnit !== ctx.workUnitRef) {
    if (typedUnit === null) {
      // Clearing it is fine on a draft; a live decision must keep the one it was accepted with.
      if (ctx.workUnitRef && ctx.status !== "draft" && ctx.status !== "merged") {
        return { error: t.errors.workUnitCannotBeCleared };
      }
      header.work_unit_ref = null;
    } else {
      const kind = await projectKindOf(db, ctx.projectId);
      if (!kind) return { error: t.errors.decisionNotFound };
      const normalized = normalizeWorkUnit(kind, typedUnit);
      if (!normalized) return { error: t.errors.workUnitInvalid(kind) };
      header.work_unit_ref = normalized;
    }
  }

  const { error } = await db.from("decision").update(header).eq("id", decisionId);
  if (error) return { error: friendly(error, t.errors.saveHeader, t.errors) };

  // Append-only is not negotiable, not even for the header (DESIGN §4.3). The body is
  // stored, not shown from the dictionary: it is the same fact for every reader.
  const { error: eventError } = await db.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: ctx.workspaceId,
    event_type: "clarified",
    body: "Header edited",
    actor_kind: "user",
  });

  revalidateDecision(ctx);
  return {
    ok: true,
    message: t.done.headerSaved,
    warning: eventError ? friendly(eventError, t.warnings.clarification, t.errors) : undefined,
  };
}

// ---------------------------------------------------------------- relations

const relationTypeSchema = z.enum(["depends_on", "conflicts_with", "reinstates"]);

export async function addRelation(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: t.errors.decisionMissing };

  const parsedType = relationTypeSchema.safeParse(text(formData, "relationType"));
  if (!parsedType.success) {
    return { error: t.errors.relationType };
  }

  const targetNumber = parseDecisionRef(text(formData, "targetRef") ?? "");
  if (targetNumber === null) return { error: t.errors.relationTarget };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.relate };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: t.errors.decisionNotFound };

  const { data } = await db
    .from("decision")
    .select("id, number")
    .eq("workspace_id", ctx.workspaceId)
    .eq("number", targetNumber)
    .maybeSingle();
  const target = data as { id: string; number: number } | null;
  if (!target) return { error: t.errors.notInWorkspace(formatDecisionRef(targetNumber)) };
  if (target.id === decisionId) return { error: t.errors.selfRelation };

  // `conflicts_with` is symmetric and stored normalized (CHECK from < to); the other two
  // are directed and read "this decision <relation> the target".
  const relationType = parsedType.data;
  const [from, to] =
    relationType === "conflicts_with" && target.id < decisionId
      ? [target.id, decisionId]
      : [decisionId, target.id];

  const insert: Record<string, unknown> = {
    workspace_id: ctx.workspaceId,
    from_decision_id: from,
    to_decision_id: to,
    relation_type: relationType,
  };
  const note = text(formData, "note");
  if (note) insert.note = note;

  const { error } = await db.from("decision_relation").insert(insert);
  if (error) {
    if (error.code === "23505") return { error: t.errors.relationExists };
    return { error: friendly(error, t.errors.addRelation, t.errors) };
  }

  revalidateDecision(ctx);
  return { ok: true, message: t.done.relatedTo(formatDecisionRef(target.number)) };
}

// ---------------------------------------------------------------- supersede

export async function supersedeDecision(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = (await getRequestDictionary()).record.actions;
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: t.errors.decisionMissing };

  const successorRef = text(formData, "successorRef");
  const newTitle = text(formData, "newTitle");
  const note = text(formData, "note");
  if (!successorRef && !newTitle) {
    return { error: t.errors.supersedeTarget };
  }

  const db = await createClient();
  if (!(await requireSession(db))) return { error: t.errors.signIn.supersede };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: t.errors.decisionNotFound };

  let successor: { id: string; number: number } | null = null;

  if (successorRef) {
    const successorNumber = parseDecisionRef(successorRef);
    if (successorNumber === null) return { error: t.errors.successorRef };
    const { data } = await db
      .from("decision")
      .select("id, number")
      .eq("workspace_id", ctx.workspaceId)
      .eq("number", successorNumber)
      .maybeSingle();
    successor = data as { id: string; number: number } | null;
    if (!successor) {
      return { error: t.errors.notInWorkspace(formatDecisionRef(successorNumber)) };
    }
    if (successor.id === decisionId) return { error: t.errors.selfSupersede };
  } else if (newTitle) {
    // The successor is filed as decided, so it needs a unit of work (proposal 2026-12-03,
    // C7): it inherits the predecessor's — it answers the same work. Without one there is
    // nothing to inherit, and inserting first would leave an orphan draft behind.
    if (!ctx.workUnitRef) return { error: t.errors.successorNeedsWorkUnit };
    // A workaround would need its own review date, which this form does not ask for.
    const inheritedType: DecisionType =
      ctx.decisionType === "workaround" ? "other" : ctx.decisionType;
    const { data, error } = await db
      .from("decision")
      .insert({
        workspace_id: ctx.workspaceId,
        project_id: ctx.projectId,
        title: newTitle,
        decision_type: inheritedType,
        captured_via: "dashboard",
        work_unit_ref: ctx.workUnitRef,
      })
      .select("id, number")
      .single();
    successor = data as { id: string; number: number } | null;
    if (error || !successor) {
      return { error: friendly(error, t.errors.createSuccessor, t.errors) };
    }

    // The note is the author's own words when there is one; the fallback is stored, so it
    // stays in one language like every other system body.
    const { error: eventError } = await db.from("decision_event").insert({
      decision_id: successor.id,
      workspace_id: ctx.workspaceId,
      event_type: "decided",
      body: note ?? `Supersedes ${formatDecisionRef(ctx.number)}.`,
      actor_kind: "user",
    });
    if (eventError) {
      return { error: friendly(eventError, t.errors.successorLeftDraft, t.errors) };
    }
  }

  if (!successor) return { error: t.errors.noSuccessor };

  // One RPC, one transaction: relation + the system `superseded` event on the predecessor.
  const { error } = await db.rpc("supersede_decision", {
    p_successor: successor.id,
    p_predecessor: decisionId,
    p_note: note ?? null,
  });
  if (error) return { error: friendly(error, t.errors.supersede, t.errors) };

  revalidateDecision(ctx);
  const path = ctx.wsSlug ? decisionPath(ctx.wsSlug, successor.number) : undefined;
  if (path) revalidatePath(path);

  return {
    ok: true,
    message: t.done.supersededBy(formatDecisionRef(successor.number)),
    ref: formatDecisionRef(successor.number),
    path,
    url: path ? absoluteUrl(path) : undefined,
  };
}
