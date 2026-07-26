"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/get-dictionary";
import { getRequestDictionary, getRequestLocale } from "@/i18n/server";
import { appUrl } from "@/lib/app-url";
import { sha256Hex } from "@/lib/hash";
import { createClient } from "@/lib/supabase/server";

// Read-only share links (DESIGN §6.4/F3): let a counterparty without an account read a
// decision thread. Only the hash is stored; the clear token is shown once, right here.
//
// The link carries a language because it has to: the proxy leaves `/share/` alone (see
// proxy.ts), so a link without one resolves to no page at all. The sender's language is
// the honest default — it is the language the record itself is kept in.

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
  const locale = await getRequestLocale();
  const { errors } = (await getDictionary(locale)).settings.shareLinks;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: errors.notSignedIn };

  const { data: decision } = await supabase
    .from("decision")
    .select("id, workspace_id")
    .eq("id", decisionId)
    .maybeSingle();
  if (!decision) return { error: errors.decisionNotFound };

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
  return { url: `${appUrl()}/${locale}/share/${token}` };
}

export async function revokeShareLink(formData: FormData) {
  const id = String(formData.get("shareId"));
  // This one throws instead of returning state, so its message is read on the error page —
  // which makes it as much reader-facing copy as anything on the form.
  const { errors } = (await getRequestDictionary()).settings.shareLinks;
  const supabase = await createClient();

  // RLS filters rows instead of raising, so a denied revoke comes back as `error: null`
  // with nothing changed: the returned rows are the only proof the link is really dead.
  const { data, error } = await supabase
    .from("share_link")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(errors.revokeFailed(error.message));
  if (!data?.length) throw new Error(errors.revokeNotYours);

  revalidatePath("/", "layout");
}
