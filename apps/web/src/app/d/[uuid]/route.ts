import { decisionPath } from "@dex/core";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Immutable permalink (contract §3): /d/{uuid} always resolves to the human permalink
// /{ws}/d/DEC-n, whatever the decision has been renamed, moved or merged into since.
//
// It carries no locale on purpose — a permalink that changes with the reader's language is
// not immutable — so it sits outside the [locale] segment and is listed as unlocalized in
// i18n/config.ts. The static `d` wins over the dynamic segment beside it, and the
// destination is written bare, which lets the proxy land it in the reader's language.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound() {
  return new NextResponse("Decision not found", { status: 404 });
}

export async function GET(request: Request, context: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await context.params;
  if (!UUID_RE.test(uuid)) return notFound();

  const db = await createClient();
  const { data } = await db
    .from("decision")
    .select("number, workspace_id")
    .eq("id", uuid)
    .maybeSingle();
  const decision = data as { number: number; workspace_id: string } | null;
  if (!decision) return notFound();

  const { data: workspaceData } = await db
    .from("workspace")
    .select("slug")
    .eq("id", decision.workspace_id)
    .maybeSingle();
  const workspace = workspaceData as { slug: string } | null;
  if (!workspace) return notFound();

  return NextResponse.redirect(
    new URL(decisionPath(workspace.slug, decision.number), request.url),
    302,
  );
}
