import { formatDecisionRef } from "@dex/core";
import { NextResponse } from "next/server";
import { sanitizeSearch } from "@/lib/decisions";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// Backing endpoint for the ⌘K palette. Searches decisions (FTS + trigram via the SQL
// function) AND evidence refs — "PR #470" must find the decision it belongs to.
export async function GET(request: Request, ctx: { params: Promise<{ ws: string }> }) {
  const { ws } = await ctx.params;
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json({ results: [] });

  const supabase = await createClient();
  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) return NextResponse.json({ results: [] }, { status: 404 });

  // A comma or parenthesis in the query is PostgREST filter syntax, not text: without
  // sanitizing, searching a real title like "unique(campaignId, contactId)" breaks the
  // filter and the evidence hits vanish silently.
  const term = sanitizeSearch(q);
  if (term.length < 2) return NextResponse.json({ results: [] });

  const [{ data: ranked }, { data: evidenceHits, error: evidenceError }] = await Promise.all([
    supabase.rpc("search_decisions", { p_workspace: workspace.id, p_q: term }),
    supabase
      .from("evidence")
      .select("decision_id, kind, external_ref, title")
      .eq("workspace_id", workspace.id)
      .or(`external_ref.ilike.%${term}%,title.ilike.%${term}%`)
      .limit(10),
  ]);
  if (evidenceError) console.error("evidence search failed", evidenceError.message);

  const ids = new Set<string>();
  for (const r of ranked ?? []) ids.add(r.decision_id as string);
  const evidenceBy = new Map<string, string>();
  for (const e of evidenceHits ?? []) {
    ids.add(e.decision_id as string);
    evidenceBy.set(e.decision_id as string, `${e.kind} ${e.external_ref ?? e.title ?? ""}`.trim());
  }
  if (ids.size === 0) return NextResponse.json({ results: [] });

  const { data: decisions } = await supabase
    .from("decision")
    .select("id, number, title, status, decision_type")
    .in("id", [...ids])
    .limit(20);

  const results = (decisions ?? []).map((d) => ({
    id: d.id,
    ref: formatDecisionRef(d.number),
    title: d.title,
    status: d.status,
    decisionType: d.decision_type,
    via: evidenceBy.get(d.id) ?? null,
    href: `/${ws}/d/${formatDecisionRef(d.number)}`,
  }));

  return NextResponse.json({ results });
}
