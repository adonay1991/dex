import {
  DECISION_STATUSES,
  DECISION_TYPES,
  decisionCreateInputSchema,
  eventAppendInputSchema,
  formatDecisionRef,
  type ParsedEvidenceRef,
  parseEvidenceRef,
} from "@dex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import { z } from "zod";
import { requireScope } from "../auth";
import type { ApiEnv } from "../context";
import { findDuplicate } from "../dedupe";
import { apiError, postgrestError } from "../errors";
import { findWorkspace, listProjects, resolveDecision, resolveProject } from "../resolve";
import {
  byTimeline,
  decisionUrl,
  EVENT_COLUMNS,
  EVIDENCE_COLUMNS,
  type EventRow,
  type EvidenceRow,
  serializeDecision,
  serializeEvent,
  serializeEvidence,
} from "../serialize";

export const decisionRoutes = new Hono<ApiEnv>();

const WRITE_SCOPES = ["capture", "decisions:write"] as const;
const READ_SCOPES = ["capture", "decisions:read"] as const;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Transitional event types an agent token must never append (contract §4.8): they would
 * promote a capture out of `draft` and past the human triage queue. Agents may still
 * record everything that does NOT move the status — clarifications, consequences, notes.
 */
const AGENT_FORBIDDEN_EVENT_TYPES: readonly string[] = [
  "proposed",
  "decided",
  "challenged",
  "reaffirmed",
  "reverted",
];

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "invalid input";
  return issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
}

function evidenceRow(
  parsed: ParsedEvidenceRef,
  workspaceId: string,
  decisionId: string,
  eventId: string | null,
  excerpt?: string,
) {
  return {
    workspace_id: workspaceId,
    decision_id: decisionId,
    event_id: eventId,
    kind: parsed.kind,
    provider: parsed.provider ?? null,
    external_ref: parsed.externalRef ?? null,
    url: parsed.url ?? null,
    excerpt: excerpt ?? null,
    occurred_at: parsed.occurredAt ?? null,
    // Short refs (#470, bare SHA) mean nothing without the project's default repo;
    // flag them so the F2 hydration pass knows what it still has to resolve.
    attrs: parsed.needsProjectContext ? { needs_project_context: true } : {},
  };
}

/** Parse every link before writing anything: a bad ref must not leave a half-built decision. */
function parseLinks(links: string[]): { parsed: ParsedEvidenceRef[] } | { badRef: string } {
  const parsed: ParsedEvidenceRef[] = [];
  for (const link of links) {
    const ref = parseEvidenceRef(link);
    if (!ref) return { badRef: link };
    parsed.push(ref);
  }
  return { parsed };
}

async function projectSlugOf(
  client: SupabaseClient,
  workspaceId: string,
  projectId: string,
): Promise<string | null> {
  const projects = await listProjects(client, workspaceId);
  return projects.find((p) => p.id === projectId)?.slug ?? null;
}

// ---------------------------------------------------------------- POST /decisions

decisionRoutes.post("/decisions", requireScope(...WRITE_SCOPES), async (c) => {
  const client = c.get("client");
  const admin = c.get("admin");
  const isAgent = c.get("tokenKind") === "agent";

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return apiError("validation_error", "body must be valid JSON");
  }

  const wsParsed = z.object({ workspaceSlug: z.string().min(1) }).safeParse(body);
  if (!wsParsed.success) return apiError("validation_error", "workspaceSlug is required");
  const parsed = decisionCreateInputSchema.safeParse(body);
  if (!parsed.success) return apiError("validation_error", firstIssue(parsed.error));
  const input = parsed.data;

  for (const participant of input.participants) {
    if (!(participant.userId || participant.displayName)) {
      return apiError("validation_error", "each participant needs a userId or a displayName");
    }
  }

  const links = parseLinks(input.links);
  if ("badRef" in links) {
    return apiError(
      "validation_error",
      `unrecognized evidence ref: ${links.badRef} (try PR#123, AB#456, a URL, a commit SHA or meeting:YYYY-MM-DD)`,
    );
  }

  const workspace = await findWorkspace(client, wsParsed.data.workspaceSlug);
  if (!workspace) {
    return apiError("not_found", `workspace not found: ${wsParsed.data.workspaceSlug}`);
  }

  // Replay of an already-served mutation: same token + same key ⇒ same decision, 200.
  const idempotencyKey = c.req.header("Idempotency-Key");
  if (idempotencyKey) {
    const { data: seen } = await admin
      .from("api_idempotency")
      .select("decision_id")
      .eq("token_id", c.get("tokenId"))
      .eq("idem_key", idempotencyKey)
      .maybeSingle();
    const decisionId = (seen as { decision_id: string } | null)?.decision_id;
    if (decisionId) {
      const { data: existing } = await client
        .from("decision")
        .select("id, number, status, title, workspace_id")
        .eq("id", decisionId)
        .maybeSingle();
      const row = existing as {
        id: string;
        number: number;
        status: string;
        title: string;
        workspace_id: string;
      } | null;
      // DEC-n is per workspace: replaying a key against a different workspace would
      // build a permalink pointing at somebody else's decision.
      if (row && row.workspace_id !== workspace.id) {
        return apiError(
          "validation_error",
          "this Idempotency-Key was already used in another workspace",
        );
      }
      if (row) {
        return Response.json({
          decision: {
            id: row.id,
            number: row.number,
            ref: formatDecisionRef(row.number),
            url: decisionUrl(workspace.slug, row.number),
            status: row.status,
            title: row.title,
          },
        });
      }
    }
  }

  const project = await resolveProject(client, workspace.id, input.projectSlug);
  if (!project) {
    return apiError(
      "not_found",
      input.projectSlug
        ? `project not found in ${workspace.slug}: ${input.projectSlug}`
        : `workspace ${workspace.slug} has no project yet — create one first`,
    );
  }

  if (c.req.query("force") !== "true") {
    const duplicate = await findDuplicate(client, workspace.id, input.title);
    if (duplicate) {
      return apiError(
        "duplicate_suspected",
        `a similar decision already exists (${formatDecisionRef(duplicate.number)}) — append an event to it, or retry with ?force=true`,
        {
          duplicate: {
            ref: formatDecisionRef(duplicate.number),
            id: duplicate.id,
            title: duplicate.title,
            url: decisionUrl(workspace.slug, duplicate.number),
          },
        },
      );
    }
  }

  // Agent captures are born draft and marked as coming through the API (DESIGN §4.8):
  // promotion to `decided` stays a human gesture in the triage queue.
  const initialStatus = isAgent ? "draft" : input.initialStatus;

  const { data: created, error: createError } = await client
    .from("decision")
    .insert({
      workspace_id: workspace.id,
      project_id: project.id,
      title: input.title,
      statement: input.statement ?? null,
      context: input.context ?? null,
      decision_type: input.decisionType,
      tags: input.tags,
      review_by: input.reviewBy ?? null,
      captured_via: isAgent ? "api" : "cli",
    })
    .select("id, number, title, status")
    .single();
  if (createError) return postgrestError(createError);
  const decision = created as { id: string; number: number; title: string; status: string };

  // Recorded as soon as the decision exists, not at the end: if a later step fails, a
  // retry with the same key must return this decision instead of creating a twin.
  // The PK on (token_id, idem_key) is what settles a genuine race — two concurrent
  // requests with the same key both get here, and the loser must hand back the winner's
  // decision and delete its own, or the client ends up with a twin it can never reach.
  if (idempotencyKey) {
    const { error: claimError } = await admin.from("api_idempotency").insert({
      token_id: c.get("tokenId"),
      idem_key: idempotencyKey,
      decision_id: decision.id,
    });
    if (claimError) {
      const { data: winner } = await admin
        .from("api_idempotency")
        .select("decision_id")
        .eq("token_id", c.get("tokenId"))
        .eq("idem_key", idempotencyKey)
        .maybeSingle();
      await admin.from("decision").delete().eq("id", decision.id);
      if (winner?.decision_id) {
        const { data: existing } = await client
          .from("decision")
          .select("id, number, title, status, workspace_id")
          .eq("id", winner.decision_id)
          .maybeSingle();
        const row = existing as {
          id: string;
          number: number;
          title: string;
          status: string;
          workspace_id: string;
        } | null;
        if (row && row.workspace_id === workspace.id) {
          return Response.json({
            decision: {
              id: row.id,
              number: row.number,
              ref: formatDecisionRef(row.number),
              url: decisionUrl(workspace.slug, row.number),
              status: row.status,
              title: row.title,
            },
          });
        }
      }
      return apiError("internal", "could not settle the idempotency claim — retry");
    }
  }

  const { error: eventError } = await client.from("decision_event").insert({
    decision_id: decision.id,
    workspace_id: workspace.id,
    event_type: initialStatus === "decided" ? "decided" : "proposed",
    occurred_at: input.occurredAt,
    actor_kind: isAgent ? "agent" : "user",
    actor_agent: isAgent ? c.get("tokenName") : null,
  });
  if (eventError) return postgrestError(eventError);

  if (links.parsed.length > 0) {
    const { error } = await client
      .from("evidence")
      .insert(links.parsed.map((ref) => evidenceRow(ref, workspace.id, decision.id, null)));
    if (error) return postgrestError(error);
  }

  if (input.participants.length > 0) {
    const { error } = await client.from("decision_participant").insert(
      input.participants.map((p) => ({
        decision_id: decision.id,
        workspace_id: workspace.id,
        user_id: p.userId ?? null,
        display_name: p.displayName ?? null,
        role: p.role,
      })),
    );
    if (error) return postgrestError(error);
  }

  // status is a projection: the initial event already moved it through the trigger.
  const { data: projected } = await client
    .from("decision")
    .select("status")
    .eq("id", decision.id)
    .maybeSingle();

  return Response.json(
    {
      decision: {
        id: decision.id,
        number: decision.number,
        ref: formatDecisionRef(decision.number),
        url: decisionUrl(workspace.slug, decision.number),
        status: (projected as { status: string } | null)?.status ?? decision.status,
        title: decision.title,
      },
    },
    { status: 201 },
  );
});

// ----------------------------------------------------------------- GET /decisions

decisionRoutes.get("/decisions", requireScope(...READ_SCOPES), async (c) => {
  const client = c.get("client");
  const workspaceSlug = c.req.query("workspace");
  if (!workspaceSlug) return apiError("validation_error", "workspace is required");

  const workspace = await findWorkspace(client, workspaceSlug);
  if (!workspace) return apiError("not_found", `workspace not found: ${workspaceSlug}`);

  const status = c.req.query("status");
  if (status && !(DECISION_STATUSES as readonly string[]).includes(status)) {
    return apiError("validation_error", `unknown status: ${status}`);
  }
  const type = c.req.query("type");
  if (type && !(DECISION_TYPES as readonly string[]).includes(type)) {
    return apiError("validation_error", `unknown decision type: ${type}`);
  }

  const rawLimit = Number.parseInt(c.req.query("limit") ?? "", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), MAX_LIMIT)
    : DEFAULT_LIMIT;

  const projects = await listProjects(client, workspace.id);
  const projectSlug = c.req.query("project");
  let projectId: string | undefined;
  if (projectSlug) {
    projectId = projects.find((p) => p.slug === projectSlug)?.id;
    if (!projectId) {
      return apiError("not_found", `project not found in ${workspace.slug}: ${projectSlug}`);
    }
  }

  let query = client
    .from("decision")
    .select("id, number, title, status, decision_type, project_id, updated_at")
    .eq("workspace_id", workspace.id)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (status) query = query.eq("status", status);
  if (type) query = query.eq("decision_type", type);
  if (projectId) query = query.eq("project_id", projectId);
  const search = c.req.query("q");
  if (search) query = query.ilike("title", `%${search}%`);

  const { data, error } = await query;
  if (error) return postgrestError(error);

  const slugById = new Map(projects.map((p) => [p.id, p.slug]));
  const rows =
    (data as
      | {
          id: string;
          number: number;
          title: string;
          status: string;
          decision_type: string;
          project_id: string;
          updated_at: string;
        }[]
      | null) ?? [];

  return Response.json({
    decisions: rows.map((row) => ({
      id: row.id,
      ref: formatDecisionRef(row.number),
      title: row.title,
      status: row.status,
      decisionType: row.decision_type,
      projectSlug: slugById.get(row.project_id) ?? null,
      updatedAt: row.updated_at,
    })),
  });
});

// ------------------------------------------------------------ GET /decisions/:ref

decisionRoutes.get("/decisions/:ref", requireScope(...READ_SCOPES), async (c) => {
  const client = c.get("client");
  const ref = c.req.param("ref");
  const resolved = await resolveDecision(client, ref, c.req.query("workspace"));
  if (!resolved) return apiError("not_found", `decision not found: ${ref}`);
  const { decision, workspace } = resolved;

  const [{ data: events }, { data: evidence }, { data: relations }] = await Promise.all([
    client.from("decision_event").select(EVENT_COLUMNS).eq("decision_id", decision.id),
    client
      .from("evidence")
      .select(EVIDENCE_COLUMNS)
      .eq("decision_id", decision.id)
      .order("created_at"),
    client
      .from("decision_relation")
      .select("id, relation_type, note, from_decision_id, to_decision_id")
      .or(`from_decision_id.eq.${decision.id},to_decision_id.eq.${decision.id}`),
  ]);

  const relationRows =
    (relations as
      | {
          id: string;
          relation_type: string;
          note: string | null;
          from_decision_id: string;
          to_decision_id: string;
        }[]
      | null) ?? [];
  const otherIds = relationRows.map((r) =>
    r.from_decision_id === decision.id ? r.to_decision_id : r.from_decision_id,
  );
  const others = new Map<string, { number: number; title: string }>();
  if (otherIds.length > 0) {
    const { data: related } = await client
      .from("decision")
      .select("id, number, title")
      .in("id", otherIds);
    for (const row of (related as { id: string; number: number; title: string }[] | null) ?? []) {
      others.set(row.id, { number: row.number, title: row.title });
    }
  }

  const projectSlug = await projectSlugOf(client, workspace.id, decision.project_id);

  return Response.json({
    decision: serializeDecision(decision, workspace.slug, projectSlug),
    events: ((events as EventRow[] | null) ?? []).sort(byTimeline).map(serializeEvent),
    evidence: ((evidence as EvidenceRow[] | null) ?? []).map(serializeEvidence),
    // Wire names match @dex/api-client's RelationRecord — the CLI is the only consumer
    // and a silent shape drift here prints "undefined" in `dex show`.
    relations: relationRows.map((r) => {
      const outgoing = r.from_decision_id === decision.id;
      const targetId = outgoing ? r.to_decision_id : r.from_decision_id;
      const target = others.get(targetId);
      return {
        id: r.id,
        relationType: r.relation_type,
        direction: outgoing ? "outgoing" : "incoming",
        note: r.note,
        targetId,
        targetRef: target ? formatDecisionRef(target.number) : undefined,
        targetTitle: target?.title ?? null,
      };
    }),
  });
});

// ----------------------------------------------------- POST /decisions/:id/events

decisionRoutes.post("/decisions/:id/events", requireScope(...WRITE_SCOPES), async (c) => {
  const client = c.get("client");
  const isAgent = c.get("tokenKind") === "agent";
  const id = c.req.param("id");

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return apiError("validation_error", "body must be valid JSON");
  }
  const parsed = eventAppendInputSchema.safeParse(body);
  if (!parsed.success) return apiError("validation_error", firstIssue(parsed.error));
  const input = parsed.data;

  // Contract §4.8: an agent captures, a human decides. Gating only the creation call was
  // not enough — appending a transitional event promotes the draft all the same and the
  // triage queue never sees it. RLS enforces the same rule underneath.
  if (isAgent && AGENT_FORBIDDEN_EVENT_TYPES.includes(input.eventType)) {
    return apiError(
      "insufficient_scope",
      `agent tokens cannot append "${input.eventType}" — promoting a capture is a human gesture`,
    );
  }

  const links = parseLinks(input.links);
  if ("badRef" in links) {
    return apiError("validation_error", `unrecognized evidence ref: ${links.badRef}`);
  }

  const resolved = await resolveDecision(client, id, c.req.query("workspace"));
  if (!resolved) return apiError("not_found", `decision not found: ${id}`);
  const { decision } = resolved;

  const { data: created, error } = await client
    .from("decision_event")
    .insert({
      decision_id: decision.id,
      workspace_id: decision.workspace_id,
      event_type: input.eventType,
      body: input.body ?? null,
      occurred_at: input.occurredAt,
      retracts_event_id: input.retractsEventId ?? null,
      payload: input.reviewBy ? { review_by: input.reviewBy } : {},
      actor_kind: isAgent ? "agent" : "user",
      actor_agent: isAgent ? c.get("tokenName") : null,
    })
    .select("id, seq, event_type")
    .single();
  if (error) return postgrestError(error);
  const event = created as { id: string; seq: number; event_type: string };

  // Extending a review moves the date on the decision too — the event is the record,
  // review_by is what the overdue query reads.
  if (input.eventType === "review_extended" && input.reviewBy) {
    await client.from("decision").update({ review_by: input.reviewBy }).eq("id", decision.id);
  }

  if (links.parsed.length > 0) {
    const { error: evidenceError } = await client
      .from("evidence")
      .insert(
        links.parsed.map((ref) => evidenceRow(ref, decision.workspace_id, decision.id, event.id)),
      );
    if (evidenceError) return postgrestError(evidenceError);
  }

  return Response.json(
    { event: { id: event.id, seq: event.seq, eventType: event.event_type } },
    { status: 201 },
  );
});

// --------------------------------------------------- POST /decisions/:id/evidence

const evidenceInputSchema = z
  .object({
    ref: z.string().min(1).optional(),
    excerpt: z.string().min(1).max(20_000).optional(),
  })
  .refine((v) => v.ref !== undefined || v.excerpt !== undefined, {
    error: "provide a ref, an excerpt, or both",
  });

decisionRoutes.post("/decisions/:id/evidence", requireScope(...WRITE_SCOPES), async (c) => {
  const client = c.get("client");
  const id = c.req.param("id");

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return apiError("validation_error", "body must be valid JSON");
  }
  const parsed = evidenceInputSchema.safeParse(body);
  if (!parsed.success) return apiError("validation_error", firstIssue(parsed.error));

  const resolved = await resolveDecision(client, id, c.req.query("workspace"));
  if (!resolved) return apiError("not_found", `decision not found: ${id}`);
  const { decision } = resolved;

  let row: ReturnType<typeof evidenceRow>;
  if (parsed.data.ref) {
    const ref = parseEvidenceRef(parsed.data.ref);
    if (!ref) return apiError("validation_error", `unrecognized evidence ref: ${parsed.data.ref}`);
    row = evidenceRow(ref, decision.workspace_id, decision.id, null, parsed.data.excerpt);
  } else {
    row = {
      workspace_id: decision.workspace_id,
      decision_id: decision.id,
      event_id: null,
      kind: "chat_excerpt",
      provider: null,
      external_ref: null,
      url: null,
      excerpt: parsed.data.excerpt ?? null,
      occurred_at: null,
      attrs: {},
    };
  }

  const { data: created, error } = await client
    .from("evidence")
    .insert(row)
    .select("id, kind")
    .single();
  if (error) return postgrestError(error);

  return Response.json({ evidence: created }, { status: 201 });
});

// -------------------------------------------------- POST /decisions/:id/supersede

const supersedeInputSchema = z.object({
  predecessorRef: z.string().min(1),
  note: z.string().max(2000).optional(),
});

decisionRoutes.post("/decisions/:id/supersede", requireScope(...WRITE_SCOPES), async (c) => {
  const client = c.get("client");
  const id = c.req.param("id");

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return apiError("validation_error", "body must be valid JSON");
  }
  const parsed = supersedeInputSchema.safeParse(body);
  if (!parsed.success) return apiError("validation_error", firstIssue(parsed.error));

  const successor = await resolveDecision(client, id, c.req.query("workspace"));
  if (!successor) return apiError("not_found", `decision not found: ${id}`);

  const predecessor = await resolveDecision(
    client,
    parsed.data.predecessorRef,
    successor.workspace.slug,
  );
  if (!predecessor) {
    return apiError("not_found", `decision not found: ${parsed.data.predecessorRef}`);
  }
  if (predecessor.decision.workspace_id !== successor.decision.workspace_id) {
    return apiError("validation_error", "both decisions must live in the same workspace");
  }

  const { error } = await client.rpc("supersede_decision", {
    p_successor: successor.decision.id,
    p_predecessor: predecessor.decision.id,
    p_note: parsed.data.note ?? null,
  });
  if (error?.code === "23505") {
    return apiError(
      "validation_error",
      `${formatDecisionRef(successor.decision.number)} already supersedes ${formatDecisionRef(predecessor.decision.number)}`,
    );
  }
  if (error) return postgrestError(error);

  return Response.json({ ok: true });
});
