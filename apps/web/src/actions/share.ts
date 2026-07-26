"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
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
  const days = Math.min(90, Math.max(1, Number(formData.get("days") ?? 30)));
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
  return { url: `${process.env.NEXT_PUBLIC_APP_URL}/share/${token}` };
}

export async function revokeShareLink(formData: FormData) {
  const id = String(formData.get("shareId"));
  const supabase = await createClient();
  await supabase.from("share_link").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/", "layout");
}
