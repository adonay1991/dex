import "server-only";
import { formatDecisionRef } from "@dex/core";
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
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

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

  const [overdue, challenged, drafts, decidedWeek, consequencesWeek] = await Promise.all([
    db
      .from("decision")
      .select("number, title, status, decision_type, review_by, updated_at")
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
      .select("decision:decision_id(number, title)")
      .eq("workspace_id", ws.id)
      .eq("event_type", "consequence_observed")
      .gte("recorded_at", weekAgo),
  ]);

  const lines: string[] = [`## Dex digest — ${ws.name}`, ""];

  const section = (
    header: string,
    rows: DigestRow[] | null | undefined,
    suffix?: (r: DigestRow) => string,
  ) => {
    if (!rows?.length) return;
    lines.push(`**${header}**`);
    for (const r of rows) {
      lines.push(`- ${link(appUrl, ws.slug, r.number, r.title)}${suffix ? ` — ${suffix(r)}` : ""}`);
    }
    lines.push("");
  };

  section(
    "⌛ Workarounds past review date",
    overdue.data as DigestRow[],
    (r) => `review was due ${r.review_by}`,
  );
  section("⚠ Challenged, awaiting resolution", challenged.data as DigestRow[]);
  section("Drafts awaiting curation", drafts.data as DigestRow[]);
  section("Decided this week", decidedWeek.data as DigestRow[]);

  const consequences = (consequencesWeek.data ?? [])
    .map((r) => r.decision as unknown as { number: number; title: string } | null)
    .filter((d): d is { number: number; title: string } => d !== null);
  if (consequences.length) {
    lines.push("**▣ Consequences observed this week**");
    const seen = new Set<number>();
    for (const d of consequences) {
      if (seen.has(d.number)) continue;
      seen.add(d.number);
      lines.push(`- ${link(appUrl, ws.slug, d.number, d.title)}`);
    }
    lines.push("");
  }

  const counts = {
    overdue: overdue.data?.length ?? 0,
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

/** Best-effort push to a Teams incoming webhook. No-op when the env var is absent. */
export async function pushDigestToTeams(markdown: string): Promise<boolean> {
  const webhook = process.env.TEAMS_WEBHOOK_URL;
  if (!webhook) return false;
  const res = await fetch(webhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: markdown }),
  });
  return res.ok;
}
