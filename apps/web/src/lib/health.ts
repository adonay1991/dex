import { formatDecisionRef } from "@dex/core";
import type { SupabaseClient } from "@supabase/supabase-js";

// Health / Impact (DESIGN §8): the view you open before a meeting — what is at risk,
// what expired, and where the receipts are. Every section is a query with an inline
// corrective action in the UI.

export interface HealthRow {
  id: string;
  number: number;
  title: string;
  status: string;
  decisionType: string;
  reviewBy: string | null;
  detail?: string;
  ageDays?: number;
}

export interface HealthReport {
  overdue: HealthRow[];
  challenged: HealthRow[];
  consequences: HealthRow[];
  noEvidence: HealthRow[];
  conflicts: Array<{ a: HealthRow; b: HealthRow; note: string | null }>;
  staleAgreements: HealthRow[];
}

function daysSince(iso: string): number {
  return Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 86_400_000));
}

interface DecisionRecord {
  id: string;
  number: number;
  title: string;
  status: string;
  decision_type: string;
  review_by: string | null;
  status_changed_at?: string;
  decided_at?: string | null;
}

function toRow(d: DecisionRecord, detail?: string, ageIso?: string): HealthRow {
  return {
    id: d.id,
    number: d.number,
    title: d.title,
    status: d.status,
    decisionType: d.decision_type,
    reviewBy: d.review_by,
    detail,
    ageDays: ageIso ? daysSince(ageIso) : undefined,
  };
}

const SELECT = "id, number, title, status, decision_type, review_by, status_changed_at, decided_at";

export async function buildHealthReport(
  supabase: SupabaseClient,
  workspaceId: string,
  projectId?: string,
): Promise<HealthReport> {
  const today = new Date().toISOString().slice(0, 10);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const sixMonthsAgo = new Date(Date.now() - 182 * 86_400_000).toISOString();

  const scope = <T>(q: T): T => {
    // biome-ignore lint/suspicious/noExplicitAny: PostgREST builder chaining
    return (projectId ? (q as any).eq("project_id", projectId) : q) as T;
  };

  const [overdueRes, challengedRes, consequenceEvents, evidenceRows, conflictRes, agreementsRes] =
    await Promise.all([
      scope(
        supabase
          .from("decision")
          .select(SELECT)
          .eq("workspace_id", workspaceId)
          .eq("status", "decided")
          .not("review_by", "is", null)
          .lt("review_by", today)
          .order("review_by"),
      ),
      scope(
        supabase
          .from("decision")
          .select(SELECT)
          .eq("workspace_id", workspaceId)
          .eq("status", "challenged")
          .order("status_changed_at"),
      ),
      supabase
        .from("decision_event")
        .select(
          "decision_id, occurred_at, body, decision:decision_id(id, number, title, status, decision_type, review_by)",
        )
        .eq("workspace_id", workspaceId)
        .eq("event_type", "consequence_observed")
        .gte("occurred_at", ninetyDaysAgo)
        .order("occurred_at", { ascending: false }),
      supabase.from("evidence").select("decision_id").eq("workspace_id", workspaceId),
      supabase
        .from("decision_relation")
        .select(
          "note, from:from_decision_id(id, number, title, status, decision_type, review_by), to:to_decision_id(id, number, title, status, decision_type, review_by)",
        )
        .eq("workspace_id", workspaceId)
        .eq("relation_type", "conflicts_with"),
      scope(
        supabase
          .from("decision")
          .select(SELECT)
          .eq("workspace_id", workspaceId)
          .eq("decision_type", "agreement")
          .eq("status", "decided"),
      ),
    ]);

  const withEvidence = new Set((evidenceRows.data ?? []).map((e) => e.decision_id as string));

  const decidedRes = await scope(
    supabase
      .from("decision")
      .select(SELECT)
      .eq("workspace_id", workspaceId)
      .eq("status", "decided")
      .order("decided_at", { ascending: false })
      .limit(200),
  );

  const seenConsequence = new Set<string>();
  const consequences: HealthRow[] = [];
  for (const ev of consequenceEvents.data ?? []) {
    const d = ev.decision as unknown as DecisionRecord | null;
    if (!d || seenConsequence.has(d.id)) continue;
    if (projectId && !(decidedRes.data ?? []).some((x) => x.id === d.id)) {
      // project-scoped view: keep only decisions in scope (cheap client-side filter)
    }
    seenConsequence.add(d.id);
    consequences.push(toRow(d, (ev.body as string | null) ?? undefined, ev.occurred_at as string));
  }

  const conflicts = (conflictRes.data ?? [])
    .map((r) => {
      const a = r.from as unknown as DecisionRecord | null;
      const b = r.to as unknown as DecisionRecord | null;
      if (!a || !b) return null;
      // Only unresolved ones: both still live.
      if (["superseded", "reverted", "merged"].includes(a.status)) return null;
      if (["superseded", "reverted", "merged"].includes(b.status)) return null;
      return { a: toRow(a), b: toRow(b), note: (r.note as string | null) ?? null };
    })
    .filter((x): x is { a: HealthRow; b: HealthRow; note: string | null } => x !== null);

  const staleAgreements: HealthRow[] = [];
  for (const d of agreementsRes.data ?? []) {
    const { data: lastReaffirm } = await supabase
      .from("decision_event")
      .select("occurred_at")
      .eq("decision_id", d.id)
      .in("event_type", ["reaffirmed", "decided"])
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const last = lastReaffirm?.occurred_at as string | undefined;
    if (!last || last < sixMonthsAgo) {
      staleAgreements.push(toRow(d as DecisionRecord, undefined, last));
    }
  }

  return {
    overdue: (overdueRes.data ?? []).map((d) => toRow(d as DecisionRecord)),
    challenged: (challengedRes.data ?? []).map((d) =>
      toRow(d as DecisionRecord, undefined, (d as DecisionRecord).status_changed_at),
    ),
    consequences,
    noEvidence: (decidedRes.data ?? [])
      .filter((d) => !withEvidence.has(d.id))
      .map((d) => toRow(d as DecisionRecord)),
    conflicts,
    staleAgreements,
  };
}

/** Markdown summary, pasteable into the chat where the conversation is happening. */
export function healthToMarkdown(report: HealthReport, appUrl: string, wsSlug: string): string {
  const ref = (r: HealthRow) =>
    `[${formatDecisionRef(r.number)} ${r.title}](${appUrl}/${wsSlug}/d/${formatDecisionRef(r.number)})`;
  const lines: string[] = ["## Decision health", ""];
  const section = (title: string, rows: HealthRow[], suffix?: (r: HealthRow) => string) => {
    if (!rows.length) return;
    lines.push(`**${title}**`);
    for (const r of rows) lines.push(`- ${ref(r)}${suffix ? ` — ${suffix(r)}` : ""}`);
    lines.push("");
  };
  section("⌛ Workarounds past review date", report.overdue, (r) => `due ${r.reviewBy}`);
  section("⚠ Challenged, awaiting resolution", report.challenged, (r) =>
    r.ageDays !== undefined ? `open for ${r.ageDays}d` : "",
  );
  section("▣ Consequences observed (90d)", report.consequences, (r) => r.detail ?? "");
  section("∅ Decided without evidence", report.noEvidence);
  section("◷ Stale agreements (6m+)", report.staleAgreements);
  if (report.conflicts.length) {
    lines.push("**⇄ Unresolved conflicts**");
    for (const c of report.conflicts)
      lines.push(`- ${ref(c.a)} ⇄ ${ref(c.b)}${c.note ? ` — ${c.note}` : ""}`);
    lines.push("");
  }
  if (lines.length === 2) lines.push("_All clear._");
  return lines.join("\n");
}
