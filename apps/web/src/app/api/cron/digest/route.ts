import { NextResponse } from "next/server";
import { buildWorkspaceDigest, pushDigestToTeams } from "@/lib/digest";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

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

  // One failing workspace must not starve the rest: Vercel crons do not retry.
  const results: Record<string, unknown> = {};
  for (const ws of workspaces ?? []) {
    try {
      const digest = await buildWorkspaceDigest(ws.slug);
      if (!digest) continue;
      const pushed = await pushDigestToTeams(digest.markdown, ws.slug);
      results[ws.slug] = {
        counts: digest.counts,
        pushedToTeams: pushed,
        markdown: digest.markdown,
      };
    } catch (error) {
      results[ws.slug] = { error: error instanceof Error ? error.message : "unknown error" };
    }
  }

  return NextResponse.json({ ok: true, results });
}
