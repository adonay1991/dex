import { formatDecisionRef } from "@dex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import { requireScope } from "../auth";
import type { ApiEnv } from "../context";
import { apiError } from "../errors";
import { chunk, DECISION_COLUMNS, type DecisionRow, findWorkspace, listProjects } from "../resolve";
import {
  byTimeline,
  EVENT_COLUMNS,
  EVIDENCE_COLUMNS,
  type EventRow,
  type EvidenceRow,
  serializeDecision,
  serializeEvent,
  serializeEvidence,
} from "../serialize";

// Export is a v1 feature on purpose (DESIGN §7): a decision log you cannot take with
// you is a decision log you cannot trust. The markdown form must stay readable with no
// app at all — that is what neutralizes lock-in.

export const exportRoutes = new Hono<ApiEnv>();

const PAGE_SIZE = 1000;

async function fetchAllDecisions(
  client: SupabaseClient,
  workspaceId: string,
): Promise<DecisionRow[]> {
  const all: DecisionRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from("decision")
      .select(DECISION_COLUMNS)
      .eq("workspace_id", workspaceId)
      .order("number")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data as DecisionRow[] | null) ?? [];
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

interface RelationRow {
  relation_type: string;
  note: string | null;
  from_decision_id: string;
  to_decision_id: string;
}

/**
 * Children must paginate too: a bare `.in()` is silently truncated at PostgREST's
 * max-rows (1000 by default). This endpoint is the anti-lock-in guarantee — a truncated
 * export is a backup that looks complete and is not.
 */
async function fetchAllPages<T>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await build(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data as T[] | null) ?? [];
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

async function fetchChildren(client: SupabaseClient, ids: string[]) {
  const events: EventRow[] = [];
  const evidence: EvidenceRow[] = [];
  const relations: RelationRow[] = [];

  for (const batch of chunk(ids)) {
    const [eventPage, evidencePage, relationPage] = await Promise.all([
      fetchAllPages<EventRow & { decision_id: string }>((from, to) =>
        client
          .from("decision_event")
          .select(`decision_id, ${EVENT_COLUMNS}`)
          .in("decision_id", batch)
          .order("decision_id")
          .order("seq")
          .range(from, to),
      ),
      fetchAllPages<EvidenceRow>((from, to) =>
        client
          .from("evidence")
          .select(EVIDENCE_COLUMNS)
          .in("decision_id", batch)
          .order("decision_id")
          .order("created_at")
          .range(from, to),
      ),
      fetchAllPages<RelationRow>((from, to) =>
        client
          .from("decision_relation")
          .select("relation_type, note, from_decision_id, to_decision_id")
          .in("from_decision_id", batch)
          .order("from_decision_id")
          .range(from, to),
      ),
    ]);
    events.push(...(eventPage as EventRow[]));
    evidence.push(...evidencePage);
    relations.push(...relationPage);
  }

  return { events, evidence, relations };
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

function evidenceLine(row: EvidenceRow): string {
  const parts = [row.kind];
  if (row.external_ref) parts.push(row.external_ref);
  if (row.title) parts.push(row.title);
  // A meeting with no title is nothing but its date — without it the line says nothing.
  if (row.occurred_at) parts.push(row.occurred_at.slice(0, 10));
  if (row.url) parts.push(row.url);
  if (row.excerpt) parts.push(`“${row.excerpt.replace(/\s+/g, " ").slice(0, 300)}”`);
  return `- ${parts.join(" · ")}`;
}

function markdownFor(
  decision: ReturnType<typeof serializeDecision>,
  events: EventRow[],
  evidence: EvidenceRow[],
  relations: { type: string; otherRef: string | null; note: string | null }[],
): string {
  const lines: string[] = [];
  lines.push(`# ${decision.ref} · ${decision.title}`, "");
  lines.push(`- **Status**: ${decision.status}`);
  lines.push(`- **Type**: ${decision.decisionType}`);
  if (decision.projectSlug) lines.push(`- **Project**: ${decision.projectSlug}`);
  if (decision.decidedAt) lines.push(`- **Decided**: ${decision.decidedAt}`);
  lines.push(`- **Recorded**: ${decision.createdAt}`);
  if (decision.reviewBy) lines.push(`- **Review by**: ${decision.reviewBy}`);
  if (decision.tags.length > 0) lines.push(`- **Tags**: ${decision.tags.join(", ")}`);
  lines.push("");

  if (decision.statement) lines.push("## Statement", "", decision.statement, "");
  if (decision.context) lines.push("## Context", "", decision.context, "");

  if (events.length > 0) {
    lines.push("## Timeline", "");
    for (const event of events) {
      const when = event.occurred_at.slice(0, 10);
      const actor = event.actor_agent ? ` (${event.actor_agent})` : "";
      const body = event.body ? ` — ${event.body.replace(/\n+/g, " ")}` : "";
      lines.push(`- **${when}** · ${event.event_type}${actor}${body}`);
    }
    lines.push("");
  }

  if (evidence.length > 0) {
    lines.push("## Evidence", "");
    lines.push(...evidence.map(evidenceLine));
    lines.push("");
  }

  if (relations.length > 0) {
    lines.push("## Relations", "");
    for (const relation of relations) {
      lines.push(
        `- ${relation.type} → ${relation.otherRef ?? "?"}${relation.note ? ` — ${relation.note}` : ""}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

exportRoutes.get("/export", requireScope("capture", "decisions:read"), async (c) => {
  const client = c.get("client");
  const workspaceSlug = c.req.query("workspace");
  if (!workspaceSlug) return apiError("validation_error", "workspace is required");
  const format = c.req.query("format") ?? "jsonl";
  if (format !== "jsonl" && format !== "markdown") {
    return apiError("validation_error", "format must be jsonl or markdown");
  }

  const workspace = await findWorkspace(client, workspaceSlug);
  if (!workspace) return apiError("not_found", `workspace not found: ${workspaceSlug}`);

  let decisions: DecisionRow[];
  try {
    decisions = await fetchAllDecisions(client, workspace.id);
  } catch (error) {
    return apiError("internal", error instanceof Error ? error.message : "export failed");
  }

  const projects = await listProjects(client, workspace.id);
  const projectSlugById = new Map(projects.map((p) => [p.id, p.slug]));
  const ids = decisions.map((d) => d.id);
  const { events, evidence, relations } = await fetchChildren(client, ids);

  const eventsByDecision = groupBy(
    events as (EventRow & { decision_id: string })[],
    (e) => e.decision_id,
  );
  const evidenceByDecision = groupBy(evidence, (e) => e.decision_id);
  const relationsByDecision = groupBy(relations, (r) => r.from_decision_id);
  const numberById = new Map(decisions.map((d) => [d.id, d.number]));

  const documents = decisions.map((row) => {
    const serialized = serializeDecision(
      row,
      workspace.slug,
      projectSlugById.get(row.project_id) ?? null,
    );
    const decisionEvents = (eventsByDecision.get(row.id) ?? []).sort(byTimeline);
    const decisionEvidence = evidenceByDecision.get(row.id) ?? [];
    const decisionRelations = (relationsByDecision.get(row.id) ?? []).map((r) => {
      const otherNumber = numberById.get(r.to_decision_id);
      return {
        type: r.relation_type,
        note: r.note,
        otherId: r.to_decision_id,
        otherRef: otherNumber === undefined ? null : formatDecisionRef(otherNumber),
      };
    });
    return { serialized, decisionEvents, decisionEvidence, decisionRelations };
  });

  if (format === "markdown") {
    const body = documents
      .map((d) =>
        markdownFor(d.serialized, d.decisionEvents, d.decisionEvidence, d.decisionRelations),
      )
      .join("\n---\n\n");
    return new Response(`# ${workspace.name} — decision log\n\n${body}`, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${workspace.slug}-decisions.md"`,
      },
    });
  }

  const body = documents
    .map((d) =>
      JSON.stringify({
        decision: d.serialized,
        events: d.decisionEvents.map(serializeEvent),
        evidence: d.decisionEvidence.map(serializeEvidence),
        relations: d.decisionRelations,
      }),
    )
    .join("\n");

  return new Response(body.length > 0 ? `${body}\n` : "", {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Content-Disposition": `attachment; filename="${workspace.slug}-decisions.jsonl"`,
    },
  });
});
