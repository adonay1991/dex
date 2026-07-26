"use server";

import {
  type DecisionType,
  decisionCreateInputSchema,
  decisionPath,
  type EvidenceKind,
  eventAppendInputSchema,
  formatDecisionRef,
  parseDecisionRef,
  parseEvidenceRef,
} from "@dex/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type Db, getProject, getWorkspaceBySlug } from "@/lib/decisions";
import { createClient } from "@/lib/supabase/server";

// Every dashboard mutation lives here (DESIGN §7): Zod schema from @dex/core → Supabase
// JS with the caller's session → revalidatePath. Server-managed columns (number, status,
// seq, recorded_at, actor_user_id, created_by) are never sent: triggers and column grants
// own them, and sending them is a permission error.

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

function firstIssue(error: { issues: readonly { message: string }[] }): string {
  return error.issues[0]?.message ?? "invalid input";
}

function friendly(error: PostgrestErrorLike | null | undefined, fallback: string): string {
  if (!error) return fallback;
  if (error.code === "42501") return "you need member access in this workspace";
  if (error.code === "23502" && error.message.includes("created_by")) {
    return "the domain migration gives created_by no default — evidence, relations and external parties cannot be written from the client yet";
  }
  return error.message;
}

function absoluteUrl(path: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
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
  wsSlug: string | null;
  projectSlug: string | null;
}

async function loadContext(db: Db, decisionId: string): Promise<DecisionContext | null> {
  const { data } = await db
    .from("decision")
    .select("id, number, workspace_id, project_id, decision_type")
    .eq("id", decisionId)
    .maybeSingle();
  const decision = data as {
    id: string;
    number: number;
    workspace_id: string;
    project_id: string;
    decision_type: DecisionType;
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
    wsSlug: (workspace.data as { slug: string } | null)?.slug ?? null,
    projectSlug: (project.data as { slug: string } | null)?.slug ?? null,
  };
}

function revalidateDecision(ctx: DecisionContext): void {
  if (!ctx.wsSlug) return;
  revalidatePath(decisionPath(ctx.wsSlug, ctx.number));
  if (ctx.projectSlug) revalidatePath(`/${ctx.wsSlug}/${ctx.projectSlug}`);
}

async function requireSession(db: Db): Promise<string | null> {
  const {
    data: { user },
  } = await db.auth.getUser();
  return user?.id ?? null;
}

// ---------------------------------------------------------------- create

export async function createDecision(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const wsSlug = text(formData, "ws");
  if (!wsSlug) return { error: "workspace missing" };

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
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const input = parsed.data;
  if (!input.projectSlug) return { error: "pick a project" };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to log decisions" };

  const workspace = await getWorkspaceBySlug(db, wsSlug);
  if (!workspace) return { error: "workspace not found" };
  const project = await getProject(db, workspace.id, input.projectSlug);
  if (!project) return { error: `project "${input.projectSlug}" not found` };

  const insert: Record<string, unknown> = {
    workspace_id: workspace.id,
    project_id: project.id,
    title: input.title,
    decision_type: input.decisionType,
    tags: input.tags,
    captured_via: "dashboard",
  };
  if (input.statement) insert.statement = input.statement;
  if (input.context) insert.context = input.context;
  if (input.reviewBy) insert.review_by = input.reviewBy;

  const { data, error } = await db.from("decision").insert(insert).select("id, number").single();
  const created = data as { id: string; number: number } | null;
  if (error || !created) return { error: friendly(error, "could not create the decision") };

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
  if (eventError) warnings.push(friendly(eventError, "the initial event was not recorded"));

  if (input.links.length > 0) {
    const { error: evidenceError } = await db
      .from("evidence")
      .insert(
        input.links.map((raw) =>
          evidenceInsertFor(raw, { workspace_id: workspace.id, decision_id: created.id }),
        ),
      );
    if (evidenceError) warnings.push(friendly(evidenceError, "evidence was not attached"));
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
      warnings.push(friendly(participantError, "participants were not recorded"));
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
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: "decision missing" };

  const parsed = eventAppendInputSchema.safeParse({
    eventType: text(formData, "eventType"),
    body: text(formData, "body"),
    occurredAt: dateToInstant(text(formData, "occurredAt")),
    retractsEventId: text(formData, "retractsEventId"),
    reviewBy: text(formData, "reviewBy"),
    links: lines(formData, "links"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const input = parsed.data;

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to append events" };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: "decision not found" };

  // "Extend" moves the review date and leaves the trace of having moved it.
  if (input.eventType === "review_extended" && input.reviewBy) {
    const { error } = await db
      .from("decision")
      .update({ review_by: input.reviewBy })
      .eq("id", decisionId);
    if (error) return { error: friendly(error, "could not extend the review date") };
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
  if (error || !event) return { error: friendly(error, "could not append the event") };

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
    if (evidenceError) warnings.push(friendly(evidenceError, "evidence was not attached"));
  }

  revalidateDecision(ctx);
  return {
    ok: true,
    message: "Event added.",
    warning: warnings.length > 0 ? warnings.join(" · ") : undefined,
  };
}

// ---------------------------------------------------------------- evidence

export async function attachEvidence(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const decisionId = text(formData, "decisionId");
  const raw = text(formData, "evidence");
  if (!decisionId) return { error: "decision missing" };
  if (!raw) return { error: "paste a reference or an excerpt" };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to attach evidence" };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: "decision not found" };

  const eventId = text(formData, "eventId");
  const base: EvidenceBase = { workspace_id: ctx.workspaceId, decision_id: decisionId };
  if (eventId) base.event_id = eventId;

  const { error } = await db.from("evidence").insert(evidenceInsertFor(raw, base));
  if (error) return { error: friendly(error, "could not attach the evidence") };

  revalidateDecision(ctx);
  return { ok: true, message: "Evidence attached." };
}

// ---------------------------------------------------------------- header

export async function updateDecisionHeader(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: "decision missing" };

  // The create schema already carries the header contract (lengths + the workaround
  // rule "temporary debt needs a review date"); only its header fields are used here.
  const parsed = decisionCreateInputSchema.safeParse({
    title: text(formData, "title"),
    statement: text(formData, "statement"),
    context: text(formData, "context"),
    decisionType: text(formData, "decisionType") ?? "other",
    reviewBy: text(formData, "reviewBy"),
    tags: commaList(formData, "tags"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const input = parsed.data;

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to edit this decision" };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: "decision not found" };

  const { error } = await db
    .from("decision")
    .update({
      title: input.title,
      statement: input.statement ?? null,
      context: input.context ?? null,
      decision_type: input.decisionType,
      tags: input.tags,
      review_by: input.reviewBy ?? null,
    })
    .eq("id", decisionId);
  if (error) return { error: friendly(error, "could not save the header") };

  // Append-only is not negotiable, not even for the header (DESIGN §4.3).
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
    message: "Header saved.",
    warning: eventError ? friendly(eventError, "the clarification was not recorded") : undefined,
  };
}

// ---------------------------------------------------------------- relations

const relationTypeSchema = z.enum(["depends_on", "conflicts_with", "reinstates"]);

export async function addRelation(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: "decision missing" };

  const parsedType = relationTypeSchema.safeParse(text(formData, "relationType"));
  if (!parsedType.success) {
    return { error: "pick depends on, conflicts with or reinstates" };
  }

  const targetNumber = parseDecisionRef(text(formData, "targetRef") ?? "");
  if (targetNumber === null) return { error: "target must be a decision ref like DEC-141" };

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to relate decisions" };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: "decision not found" };

  const { data } = await db
    .from("decision")
    .select("id, number")
    .eq("workspace_id", ctx.workspaceId)
    .eq("number", targetNumber)
    .maybeSingle();
  const target = data as { id: string; number: number } | null;
  if (!target) return { error: `${formatDecisionRef(targetNumber)} is not in this workspace` };
  if (target.id === decisionId) return { error: "a decision cannot relate to itself" };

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
    if (error.code === "23505") return { error: "that relation already exists" };
    return { error: friendly(error, "could not add the relation") };
  }

  revalidateDecision(ctx);
  return { ok: true, message: `Related to ${formatDecisionRef(target.number)}.` };
}

// ---------------------------------------------------------------- supersede

export async function supersedeDecision(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const decisionId = text(formData, "decisionId");
  if (!decisionId) return { error: "decision missing" };

  const successorRef = text(formData, "successorRef");
  const newTitle = text(formData, "newTitle");
  const note = text(formData, "note");
  if (!successorRef && !newTitle) {
    return { error: "give an existing ref (DEC-141) or a title for the new decision" };
  }

  const db = await createClient();
  if (!(await requireSession(db))) return { error: "sign in to supersede decisions" };

  const ctx = await loadContext(db, decisionId);
  if (!ctx) return { error: "decision not found" };

  let successor: { id: string; number: number } | null = null;

  if (successorRef) {
    const successorNumber = parseDecisionRef(successorRef);
    if (successorNumber === null) return { error: "the successor ref must look like DEC-141" };
    const { data } = await db
      .from("decision")
      .select("id, number")
      .eq("workspace_id", ctx.workspaceId)
      .eq("number", successorNumber)
      .maybeSingle();
    successor = data as { id: string; number: number } | null;
    if (!successor) {
      return { error: `${formatDecisionRef(successorNumber)} is not in this workspace` };
    }
    if (successor.id === decisionId) return { error: "a decision cannot supersede itself" };
  } else if (newTitle) {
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
      })
      .select("id, number")
      .single();
    successor = data as { id: string; number: number } | null;
    if (error || !successor) return { error: friendly(error, "could not create the successor") };

    const { error: eventError } = await db.from("decision_event").insert({
      decision_id: successor.id,
      workspace_id: ctx.workspaceId,
      event_type: "decided",
      body: note ?? `Supersedes ${formatDecisionRef(ctx.number)}.`,
      actor_kind: "user",
    });
    if (eventError) return { error: friendly(eventError, "the successor was left as a draft") };
  }

  if (!successor) return { error: "no successor resolved" };

  // One RPC, one transaction: relation + the system `superseded` event on the predecessor.
  const { error } = await db.rpc("supersede_decision", {
    p_successor: successor.id,
    p_predecessor: decisionId,
    p_note: note ?? null,
  });
  if (error) return { error: friendly(error, "could not supersede the decision") };

  revalidateDecision(ctx);
  const path = ctx.wsSlug ? decisionPath(ctx.wsSlug, successor.number) : undefined;
  if (path) revalidatePath(path);

  return {
    ok: true,
    message: `Superseded by ${formatDecisionRef(successor.number)}.`,
    ref: formatDecisionRef(successor.number),
    path,
    url: path ? absoluteUrl(path) : undefined,
  };
}
