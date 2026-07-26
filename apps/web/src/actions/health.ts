"use server";

import { revalidatePath } from "next/cache";
import { getRequestDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

// Inline corrective actions for the Health view: the list does not just flag debt,
// it lets you settle it (DESIGN §8). Errors surface — a viewer clicking "Revalidate"
// must not get a silent no-op that looks like success.

export async function reaffirmDecision(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, review_by")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) throw new Error(t.decisionNotFound);

  const { error } = await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "reaffirmed",
    body: "Reviewed from Health: still valid.",
  });
  if (error) throw new Error(t.revalidate(error.message));

  revalidatePath(`/${ws}/health`);
}

export async function extendReview(formData: FormData) {
  const t = (await getRequestDictionary()).health.actionErrors;
  const decisionId = String(formData.get("decisionId"));
  const ws = String(formData.get("ws"));
  const requested = Number(formData.get("days"));
  const days = Number.isFinite(requested) ? Math.min(365, Math.max(1, Math.trunc(requested))) : 30;
  const supabase = await createClient();

  const { data: decision } = await supabase
    .from("decision")
    .select("workspace_id, review_by")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) throw new Error(t.decisionNotFound);

  const base = decision.review_by ? new Date(decision.review_by) : new Date();
  const from = base.getTime() > Date.now() ? base : new Date();
  const next = new Date(from.getTime() + days * 86_400_000).toISOString().slice(0, 10);

  // The event is the record and review_by is what the overdue query reads: if the event
  // fails, the date must not move (that would leave the debt reset with no trace).
  const { error: eventError } = await supabase.from("decision_event").insert({
    decision_id: decisionId,
    workspace_id: decision.workspace_id,
    event_type: "review_extended",
    body: `Review extended to ${next}.`,
    payload: { review_by: next },
  });
  if (eventError) throw new Error(t.extend(eventError.message));

  const { error: updateError } = await supabase
    .from("decision")
    .update({ review_by: next })
    .eq("id", decisionId);
  if (updateError) throw new Error(t.extendedButNotMoved(updateError.message));

  revalidatePath(`/${ws}/health`);
}
