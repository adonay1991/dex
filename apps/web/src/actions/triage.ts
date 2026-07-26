"use server";

import { revalidatePath } from "next/cache";
import { getRequestDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

// Promotion is append-only like everything else: a `decided` event, never a status edit.

export async function promoteDraft(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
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

  revalidatePath(`/${ws}/triage`);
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

  const { data: drafts } = await supabase
    .from("decision")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("status", "draft");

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

  revalidatePath(`/${ws}/triage`);
}

/** Discarding a draft: a note + revert, so the record of the false positive survives. */
export async function discardDraft(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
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

  revalidatePath(`/${ws}/triage`);
}
