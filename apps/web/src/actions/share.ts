"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { appUrl } from "@/lib/app-url";
import { sha256Hex } from "@/lib/hash";
import { createClient } from "@/lib/supabase/server";

// Read-only share links (DESIGN §6.4/F3): let a counterparty without an account read a
// decision thread. Only the hash is stored; the clear token is shown once, right here.

export interface ShareState {
  url?: string;
  error?: string;
}

export async function createShareLink(_prev: ShareState, formData: FormData): Promise<ShareState> {
  const decisionId = String(formData.get("decisionId"));
  // A Server Action is a public endpoint: `days=abc` would make Number() NaN and blow up
  // the Date constructor with an uncaught RangeError.
  const requested = Number(formData.get("days"));
  const days = Number.isFinite(requested) ? Math.min(90, Math.max(1, Math.trunc(requested))) : 30;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "sign in required" };

  const { data: decision } = await supabase
    .from("decision")
    .select("id, workspace_id")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) return { error: "decision not found" };

  const token = randomBytes(32).toString("base64url");
  const { error } = await supabase.from("share_link").insert({
    workspace_id: decision.workspace_id,
    decision_id: decision.id,
    token_hash: sha256Hex(token),
    token_prefix: token.slice(0, 8),
    expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
    created_by: user.id,
  });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return { url: `${appUrl()}/share/${token}` };
}

export async function revokeShareLink(formData: FormData) {
  const id = String(formData.get("shareId"));
  const supabase = await createClient();

  // RLS filters rows instead of raising, so a denied revoke comes back as `error: null`
  // with nothing changed: the returned rows are the only proof the link is really dead.
  const { data, error } = await supabase
    .from("share_link")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(`could not revoke the share link: ${error.message}`);
  if (!data?.length) {
    throw new Error("could not revoke the share link: it does not exist, or it is not yours");
  }

  revalidatePath("/", "layout");
}
