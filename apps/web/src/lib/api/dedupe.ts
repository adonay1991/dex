import type { SupabaseClient } from "@supabase/supabase-js";

// v1 dedupe (DESIGN §3): the trigram/FTS index proposes candidates, a lexical overlap
// check decides. Cheap, explainable, and it fails towards asking rather than blocking —
// `?force=true` always wins.

export const DUPLICATE_OVERLAP_THRESHOLD = 0.7;
const CANDIDATE_LIMIT = 10;
/**
 * Exact at the scale v1 is designed for — DESIGN §3 already sets ~500 decisions as the
 * point where dedupe gets revisited (pgvector), which is where this window stops being
 * enough.
 */
const RECENT_SCAN_LIMIT = 300;

// Words that carry no signal in a decision title, in both languages the team writes in.
const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "to",
  "for",
  "in",
  "on",
  "with",
  "and",
  "or",
  "we",
  "our",
  "is",
  "are",
  "be",
  "by",
  "at",
  "as",
  "from",
  "that",
  "this",
  "it",
  "its",
  "will",
  "should",
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "de",
  "del",
  "en",
  "con",
  "y",
  "o",
  "por",
  "para",
  "que",
  "se",
  "es",
  "al",
  "lo",
  "su",
  "sus",
]);

export function titleTokens(title: string): Set<string> {
  const tokens = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
  return new Set(tokens);
}

/**
 * Containment rather than Jaccard: "Restore unique(campaignId, contactId)" and
 * "Restore unique(campaignId, contactId) after the CRM idempotency agreement" are the
 * same decision, and Jaccard would score them far apart because of the tail.
 */
export function tokenOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / Math.min(a.size, b.size);
}

export interface DuplicateHit {
  id: string;
  number: number;
  title: string;
  status: string;
}

export async function findDuplicate(
  client: SupabaseClient,
  workspaceId: string,
  title: string,
): Promise<DuplicateHit | null> {
  const byId = new Map<string, DuplicateHit>();

  // (a) Index-backed recall: reaches decisions of any age.
  const { data: ranked } = await client.rpc("search_decisions", {
    p_workspace: workspaceId,
    p_q: title,
  });
  const ids = ((ranked as { decision_id: string }[] | null) ?? [])
    .slice(0, CANDIDATE_LIMIT)
    .map((r) => r.decision_id);
  if (ids.length > 0) {
    const { data } = await client
      .from("decision")
      .select("id, number, title, status")
      .in("id", ids)
      .neq("status", "merged");
    for (const row of (data as DuplicateHit[] | null) ?? []) byId.set(row.id, row);
  }

  // (b) search_decisions runs websearch_to_tsquery, which ANDs every term: a title with
  // one extra word ("… on leads again") matches nothing at all. Scanning the newest
  // titles is what actually catches the near-duplicate an agent is about to create.
  const { data: recent } = await client
    .from("decision")
    .select("id, number, title, status")
    .eq("workspace_id", workspaceId)
    .neq("status", "merged")
    .order("updated_at", { ascending: false })
    .limit(RECENT_SCAN_LIMIT);
  for (const row of (recent as DuplicateHit[] | null) ?? []) byId.set(row.id, row);

  const candidates = [...byId.values()];
  const target = titleTokens(title);
  let best: { hit: DuplicateHit; score: number } | null = null;
  for (const candidate of candidates) {
    const score = tokenOverlap(target, titleTokens(candidate.title));
    if (score >= DUPLICATE_OVERLAP_THRESHOLD && (!best || score > best.score)) {
      best = { hit: candidate, score };
    }
  }
  return best?.hit ?? null;
}
