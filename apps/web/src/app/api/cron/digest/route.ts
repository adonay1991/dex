import { NextResponse } from "next/server";
import { buildWorkspaceDigest, pushDigestToTeams } from "@/lib/digest";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

// Weekly digest endpoint. Wire it to a scheduler (Vercel cron: weekly) with
// Authorization: Bearer $CRON_SECRET. Manual run:
//   curl -H "Authorization: Bearer $CRON_SECRET" "$APP/api/cron/digest?workspace=atlax"
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const only = searchParams.get("workspace");

  const db = createAdminClient();
  const { data: workspaces } = only
    ? { data: [{ slug: only }] }
    : await db.from("workspace").select("slug");

  const results: Record<string, unknown> = {};
  for (const ws of workspaces ?? []) {
    const digest = await buildWorkspaceDigest(ws.slug);
    if (!digest) continue;
    const pushed = await pushDigestToTeams(digest.markdown);
    results[ws.slug] = { counts: digest.counts, pushedToTeams: pushed, markdown: digest.markdown };
  }

  return NextResponse.json({ ok: true, results });
}
