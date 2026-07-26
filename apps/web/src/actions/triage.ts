"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Promotion is append-only like everything else: a `decided` event, never a status edit.

export async function promoteDraft(formData: FormData) {
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, status")
    .eq("id", decisionId)
    .maybeSingle();
  if (decision?.status !== "draft") return;

  await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "decided",
    body: "Promoted from draft after review.",
  });

  revalidatePath(`/${ws}/triage`);
}

export async function promoteAllDrafts(formData: FormData) {
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) return;

  const { data: drafts } = await supabase
    .from("decision")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("status", "draft");

  for (const d of drafts ?? []) {
    await supabase.from("decision_event").insert({
      decision_id: d.id,
      workspace_id: workspace.id,
      event_type: "decided",
      body: "Promoted from draft after review (bulk).",
    });
  }

  revalidatePath(`/${ws}/triage`);
}

/** Discarding a draft: a note + revert, so the record of the false positive survives. */
export async function discardDraft(formData: FormData) {
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, status")
    .eq("id", decisionId)
    .maybeSingle();
  if (decision?.status !== "draft") return;

  await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "reverted",
    body: "Discarded in triage: not a decision worth keeping.",
  });

  revalidatePath(`/${ws}/triage`);
}
