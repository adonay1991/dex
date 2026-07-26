import "server-only";
import { formatDecisionRef, isReviewOverdue, latestRevalidation } from "@dex/core";
import { appUrl as appUrlOf } from "@/lib/app-url";
import { type RetractableEvent, retractedEventIds } from "@/lib/decisions";
import { EVENT_WITH_DECISION_BRIEF } from "@/lib/embeds";
import { createAdminClient } from "@/lib/supabase/admin";

// Weekly digest + "decisions this week" — the payoff loop (DESIGN §7): the ONE push
// channel the team actually reads. Markdown-first; Teams delivery is env-gated.

interface DigestRow {
  number: number;
  title: string;
  status: string;
  decision_type: string;
  review_by: string | null;
  updated_at: string;
}

function link(appUrl: string, ws: string, n: number, title: string): string {
  return `[${formatDecisionRef(n)} ${title}](${appUrl}/${ws}/d/${formatDecisionRef(n)})`;
}

export interface WorkspaceDigest {
  markdown: string;
  counts: {
    overdue: number;
    challenged: number;
    drafts: number;
    decidedThisWeek: number;
    consequencesThisWeek: number;
  };
}

export async function buildWorkspaceDigest(wsSlug: string): Promise<WorkspaceDigest | null> {
  const db = createAdminClient();
  const base = appUrlOf();

  const { data: ws } = await db
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", wsSlug)
    .maybeSingle();
  if (!ws) return null;

  // surface overdue reviews first (also emits pending review_due system events)
  await db.rpc("emit_review_due").then(
    () => undefined,
    () => undefined,
  );

  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const today = new Date().toISOString().slice(0, 10);

  const [overdue, challenged, drafts, decidedWeek, consequencesWeek, retractionsWeek] =
    await Promise.all([
      db
        .from("decision")
        .select("id, number, title, status, decision_type, review_by, updated_at")
        .eq("workspace_id", ws.id)
        .eq("status", "decided")
        .not("review_by", "is", null)
        .lt("review_by", today)
        .order("review_by"),
      db
        .from("decision")
        .select("number, title, status, decision_type, review_by, updated_at")
        .eq("workspace_id", ws.id)
        .eq("status", "challenged")
        .order("status_changed_at"),
      db
        .from("decision")
        .select("number, title, status, decision_type, review_by, updated_at")
        .eq("workspace_id", ws.id)
        .eq("status", "draft")
        .order("created_at"),
      db
        .from("decision")
        .select("number, title, status, decision_type, review_by, updated_at, decided_at")
        .eq("workspace_id", ws.id)
        .gte("decided_at", weekAgo)
        .order("decided_at", { ascending: false }),
      db
        .from("decision_event")
        .select(EVENT_WITH_DECISION_BRIEF)
        .eq("workspace_id", ws.id)
        .eq("event_type", "consequence_observed")
        .gte("recorded_at", weekAgo),
      // Retractions, to keep withdrawn consequences out of the message pushed to the team.
      db
        .from("decision_event")
        .select("id, event_type, occurred_at, recorded_at, seq, retracts_event_id")
        .eq("workspace_id", ws.id)
        .eq("event_type", "retracted"),
    ]);
  const retracted = retractedEventIds((retractionsWeek.data ?? []) as RetractableEvent[]);

  // The same exception Health and the timeline apply: a workaround revalidated after its
  // review date is settled. Otherwise Monday's message names rows the app no longer flags.
  const overdueRows = (overdue.data ?? []) as (DigestRow & { id: string })[];
  const stillOverdue: DigestRow[] = [];
  if (overdueRows.length > 0) {
    const { data: reviews } = await db
      .from("decision_event")
      .select("id, decision_id, occurred_at, event_type")
      .in(
        "decision_id",
        overdueRows.map((r) => r.id),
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
    for (const row of overdueRows) {
      const revalidated = latestRevalidation(byDecision.get(row.id) ?? []);
      if (isReviewOverdue(row.status, row.review_by, revalidated)) stillOverdue.push(row);
    }
  }

  const lines: string[] = [`## Dex digest — ${ws.name}`, ""];

  const section = (
    header: string,
    rows: DigestRow[] | null | undefined,
    suffix?: (r: DigestRow) => string,
  ) => {
    if (!rows?.length) return;
    lines.push(`**${header}**`);
    for (const r of rows) {
      lines.push(`- ${link(base, ws.slug, r.number, r.title)}${suffix ? ` — ${suffix(r)}` : ""}`);
    }
    lines.push("");
  };

  section("⌛ Workarounds past review date", stillOverdue, (r) => `review was due ${r.review_by}`);
  section("⚠ Challenged, awaiting resolution", challenged.data as DigestRow[]);
  section("Drafts awaiting curation", drafts.data as DigestRow[]);
  section("Decided this week", decidedWeek.data as DigestRow[]);

  const consequences = (consequencesWeek.data ?? [])
    .filter((r) => !retracted.has(r.id as string))
    .map((r) => r.decision as unknown as { number: number; title: string } | null)
    .filter((d): d is { number: number; title: string } => d !== null);
  if (consequences.length) {
    lines.push("**▣ Consequences observed this week**");
    const seen = new Set<number>();
    for (const d of consequences) {
      if (seen.has(d.number)) continue;
      seen.add(d.number);
      lines.push(`- ${link(base, ws.slug, d.number, d.title)}`);
    }
    lines.push("");
  }

  const counts = {
    overdue: stillOverdue.length,
    challenged: challenged.data?.length ?? 0,
    drafts: drafts.data?.length ?? 0,
    decidedThisWeek: decidedWeek.data?.length ?? 0,
    consequencesThisWeek: consequences.length,
  };

  if (!counts.overdue && !counts.challenged && !counts.drafts && !counts.decidedThisWeek) {
    lines.push("_All clear: no overdue reviews, open challenges or pending drafts._");
  }

  return { markdown: lines.join("\n"), counts };
}

/**
 * Webhook for a specific workspace. Per-workspace first
 * (`TEAMS_WEBHOOK_URL_<SLUG_UPPER>`), then the global one — but the global URL only
 * applies to the workspace named in `TEAMS_WEBHOOK_WORKSPACE`. Without that guard, the
 * Monday a second workspace exists its digest lands in the other team's channel.
 */
export function teamsWebhookFor(wsSlug: string): string | null {
  const specific = process.env[`TEAMS_WEBHOOK_URL_${wsSlug.toUpperCase().replace(/-/g, "_")}`];
  if (specific) return specific;
  const global = process.env.TEAMS_WEBHOOK_URL;
  if (!global) return null;
  const target = process.env.TEAMS_WEBHOOK_WORKSPACE;
  return target && target === wsSlug ? global : null;
}

/** Best-effort push. Returns false when there is no webhook or the call fails. */
export async function pushDigestToTeams(markdown: string, wsSlug: string): Promise<boolean> {
  const webhook = teamsWebhookFor(wsSlug);
  if (!webhook) return false;
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: markdown }),
    });
    return res.ok;
  } catch {
    return false; // a DNS/network failure must not abort the remaining workspaces
  }
}
