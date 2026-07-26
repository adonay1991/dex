import { formatDecisionRef, isReviewOverdue, latestRevalidation } from "@dex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { output as enOutput } from "@/i18n/dictionaries/en/output";
import { type RetractableEvent, retractedEventIds } from "@/lib/decisions";
import { EVENT_WITH_DECISION, RELATION_WITH_BOTH_SIDES } from "@/lib/embeds";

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

  const [
    overdueCandidatesRes,
    challengedRes,
    consequenceEvents,
    evidenceRows,
    retractionRes,
    conflictRes,
    agreementsRes,
  ] = await Promise.all([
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
      // Declared in lib/embeds.ts so embeds.test.ts runs it against the real PostgREST:
      // a composite FK embedded by column is rejected silently and empties this section.
      .select(EVENT_WITH_DECISION)
      .eq("workspace_id", workspaceId)
      .eq("event_type", "consequence_observed")
      .gte("occurred_at", ninetyDaysAgo)
      .order("occurred_at", { ascending: false }),
    supabase.from("evidence").select("decision_id").eq("workspace_id", workspaceId),
    // Every retraction in the workspace, once. Health is read by people about to walk into
    // a meeting and its "Copy as summary" is pasted into the chat: quoting an entry the
    // record itself shows struck through is exactly what append-only + retract exists to
    // prevent. Retractions are rare, and the chain rules (retracting a retraction reinstates
    // its target) need the whole set, not a window.
    supabase
      .from("decision_event")
      .select("id, event_type, occurred_at, recorded_at, seq, retracts_event_id")
      .eq("workspace_id", workspaceId)
      .eq("event_type", "retracted"),
    supabase
      .from("decision_relation")
      .select(RELATION_WITH_BOTH_SIDES)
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
  const retracted = retractedEventIds((retractionRes.data ?? []) as RetractableEvent[]);

  const decidedRes = await scope(
    supabase
      .from("decision")
      .select(SELECT)
      .eq("workspace_id", workspaceId)
      .eq("status", "decided")
      .order("decided_at", { ascending: false })
      .limit(200),
  );

  const inScope = projectId ? new Set((decidedRes.data ?? []).map((d) => d.id as string)) : null;

  const seenConsequence = new Set<string>();
  const consequences: HealthRow[] = [];
  for (const ev of consequenceEvents.data ?? []) {
    const d = ev.decision as unknown as DecisionRecord | null;
    if (retracted.has(ev.id as string)) continue; // struck through on the record, so not here
    if (!d || seenConsequence.has(d.id)) continue;
    if (inScope && !inScope.has(d.id)) continue; // project-scoped view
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

  // One query for every agreement (the previous per-row await was N+1: 200 agreements
  // meant 200 sequential round-trips on every render of /health).
  const agreementRows = (agreementsRes.data ?? []) as DecisionRecord[];
  const lastValidation = new Map<string, string>();
  if (agreementRows.length > 0) {
    const { data: validations } = await supabase
      .from("decision_event")
      .select("id, decision_id, occurred_at")
      .in(
        "decision_id",
        agreementRows.map((d) => d.id),
      )
      .in("event_type", ["reaffirmed", "decided"]);
    for (const ev of (validations ?? []) as {
      id: string;
      decision_id: string;
      occurred_at: string;
    }[]) {
      if (retracted.has(ev.id)) continue; // a withdrawn reaffirmation validates nothing
      const current = lastValidation.get(ev.decision_id);
      if (!current || Date.parse(ev.occurred_at) > Date.parse(current)) {
        lastValidation.set(ev.decision_id, ev.occurred_at);
      }
    }
  }
  const staleAgreements: HealthRow[] = agreementRows
    .filter((d) => {
      const last = lastValidation.get(d.id);
      return !last || Date.parse(last) < Date.parse(sixMonthsAgo);
    })
    .map((d) => toRow(d, undefined, lastValidation.get(d.id)));

  // A workaround revalidated after its review date is settled again — the rule lives in
  // @dex/core so this view, the timeline and the record answer it identically. Without it
  // "Revalidate" left the row here forever and the button looked broken.
  const overdueCandidates = (overdueCandidatesRes.data ?? []) as DecisionRecord[];
  const revalidations = new Map<string, string | null>();
  if (overdueCandidates.length > 0) {
    const { data: reviews } = await supabase
      .from("decision_event")
      .select("id, decision_id, occurred_at, event_type")
      .in(
        "decision_id",
        overdueCandidates.map((d) => d.id),
      )
      .in("event_type", ["reaffirmed", "review_extended"]);
    const byDecision = new Map<string, { eventType: string; occurredAt: string }[]>();
    for (const ev of (reviews ?? []) as {
      id: string;
      decision_id: string;
      occurred_at: string;
      event_type: string;
    }[]) {
      if (retracted.has(ev.id)) continue;
      const list = byDecision.get(ev.decision_id) ?? [];
      list.push({ eventType: ev.event_type, occurredAt: ev.occurred_at });
      byDecision.set(ev.decision_id, list);
    }
    for (const [decisionId, events] of byDecision) {
      revalidations.set(decisionId, latestRevalidation(events));
    }
  }

  return {
    overdue: overdueCandidates
      .filter((d) => isReviewOverdue(d.status, d.review_by, revalidations.get(d.id) ?? null))
      .map((d) => toRow(d)),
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

export type HealthSummaryStrings = typeof enOutput.healthSummary;

/**
 * Markdown summary, pasteable into the chat where the conversation is happening.
 *
 * `t` is the `output.healthSummary` namespace of the language the page was read in. It is
 * required on purpose: this text leaves the product through the clipboard, and a default
 * here would be a silent fallback to English that nothing on screen would reveal.
 */
export function healthToMarkdown(
  report: HealthReport,
  appUrl: string,
  wsSlug: string,
  t: HealthSummaryStrings,
): string {
  const ref = (r: HealthRow) =>
    `[${formatDecisionRef(r.number)} ${r.title}](${appUrl}/${wsSlug}/d/${formatDecisionRef(r.number)})`;
  const lines: string[] = [`## ${t.title}`, ""];
  const section = (title: string, rows: HealthRow[], suffix?: (r: HealthRow) => string) => {
    if (!rows.length) return;
    lines.push(`**${title}**`);
    for (const r of rows) lines.push(`- ${ref(r)}${suffix ? ` — ${suffix(r)}` : ""}`);
    lines.push("");
  };
  section(t.overdue, report.overdue, (r) => t.overdueDue(r.reviewBy ?? ""));
  section(t.challenged, report.challenged, (r) =>
    r.ageDays !== undefined ? t.challengedAge(r.ageDays) : "",
  );
  section(t.consequences, report.consequences, (r) => r.detail ?? "");
  section(t.noEvidence, report.noEvidence);
  section(t.staleAgreements, report.staleAgreements);
  if (report.conflicts.length) {
    lines.push(`**${t.conflicts}**`);
    for (const c of report.conflicts)
      lines.push(`- ${ref(c.a)} ⇄ ${ref(c.b)}${c.note ? ` — ${c.note}` : ""}`);
    lines.push("");
  }
  if (lines.length === 2) lines.push(`_${t.allClear}_`);
  return lines.join("\n");
}
