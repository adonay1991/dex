"use server";

import { revalidatePath } from "next/cache";
import { getRequestDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

// Promotion is append-only like everything else: a `decided` event, never a status edit.

/**
 * These actions are fired from two places now — the queue and the record itself — so the
 * revalidation has to cover the whole workspace subtree, not one page. It also has to be
 * written with the dynamic segments: real paths carry the locale (`/es/personal/triage`),
 * so the `/${ws}/triage` these actions used to pass matched no route at all, and the queue
 * only looked fresh because it is `force-dynamic`. The sidebar's draft counter lives in the
 * layout, which is why the scope is `layout` and not `page`.
 *
 * The pattern form invalidates the server cache but does NOT purge the client router cache
 * for the page you are standing on — measured: promoting from a record left the draft
 * banner on screen until a manual reload. So the caller also passes the concrete path it
 * wants back, and that one is revalidated literally.
 */
function revalidateWorkspace(formData: FormData): void {
  revalidatePath("/[locale]/[ws]", "layout");
  const here = formData.get("path");
  if (typeof here === "string" && here.startsWith("/")) revalidatePath(here);
}

export async function promoteDraft(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, status")
    .eq("id", decisionId)
    .maybeSingle();
  if (decision?.status !== "draft") return;

  const { error } = await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "decided",
    body: "Promoted from draft after review.",
  });
  if (error) throw new Error(t.promote(error.message));

  revalidateWorkspace(formData);
}

export async function promoteAllDrafts(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) throw new Error(t.workspaceNotFound);

  // Only drafts that already carry their unit of work: the rest cannot be accepted
  // (proposal 2026-12-03, C7), and one of them in the batch would fail the whole insert.
  const { data: drafts } = await supabase
    .from("decision")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("status", "draft")
    .not("work_unit_ref", "is", null);

  const rows = drafts ?? [];
  if (rows.length > 0) {
    // One round-trip, and a failure is reported instead of leaving half the queue
    // promoted while the button looks like it worked.
    const { error } = await supabase.from("decision_event").insert(
      rows.map((d) => ({
        decision_id: d.id,
        workspace_id: workspace.id,
        event_type: "decided" as const,
        body: "Promoted from draft after review (bulk).",
      })),
    );
    if (error) throw new Error(t.promoteBulk(error.message));
  }

  revalidateWorkspace(formData);
}

/** Discarding a draft: a note + revert, so the record of the false positive survives. */
export async function discardDraft(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, status")
    .eq("id", decisionId)
    .maybeSingle();
  if (decision?.status !== "draft") return;

  const { error } = await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "reverted",
    body: "Discarded in triage: not a decision worth keeping.",
  });
  if (error) throw new Error(t.discard(error.message));

  revalidateWorkspace(formData);
}
