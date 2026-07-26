"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Inline corrective actions for the Health view: the list does not just flag debt,
// it lets you settle it (DESIGN §8).

export async function reaffirmDecision(formData: FormData) {
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) return;

  await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "reaffirmed",
    body: "Reviewed from Health: still valid.",
  });

  revalidatePath(`/${ws}/health`);
}

export async function extendReview(formData: FormData) {
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const days = Number(formData.get("days") ?? 30);
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, review_by")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) return;

  const base = decision.review_by ? new Date(decision.review_by) : new Date();
  const from = base.getTime() > Date.now() ? base : new Date();
  const next = new Date(from.getTime() + days * 86_400_000).toISOString().slice(0, 10);

  // The event carries the new date (contract: review_extended requires reviewBy)…
  await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "review_extended",
    body: `Review extended to ${next}.`,
    payload: { review_by: next },
  });
  // …and the header field follows it.
  await supabase.from("decision").update({ review_by: next }).eq("id", decisionId);

  revalidatePath(`/${ws}/health`);
}
