"use server";

import { redirect } from "next/navigation";
import { sha256Hex } from "@/lib/api/token-crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Acceptance is the one flow that must run with the admin client: the invitee is not a
// member yet, so RLS would reject both the lookup and the membership insert. Everything
// this action does is therefore checked by hand — token hash, expiry, single use, and
// that the signed-in email is the one that was invited.

/** Deliberately identical for unknown, expired, already-accepted and wrong-recipient. */
const GENERIC_FAILURE = "This invitation link is not valid (it may have expired or been used).";

export interface AcceptState {
  error?: string;
}

interface InvitationRow {
  id: string;
  workspace_id: string;
  email: string;
  role: string;
  expires_at: string;
  accepted_at: string | null;
}

export async function lookupInvitation(
  token: string,
  userEmail: string | undefined,
): Promise<{ workspaceName: string; workspaceSlug: string; role: string } | null> {
  if (!userEmail) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("workspace_invitation")
    .select("id, workspace_id, email, role, expires_at, accepted_at")
    .eq("token_hash", sha256Hex(token))
    .maybeSingle();

  const invitation = data as InvitationRow | null;
  if (!invitation || invitation.accepted_at) return null;
  if (Date.parse(invitation.expires_at) <= Date.now()) return null;
  if (invitation.email.toLowerCase() !== userEmail.toLowerCase()) return null;

  const { data: workspace } = await admin
    .from("workspace")
    .select("slug, name")
    .eq("id", invitation.workspace_id)
    .maybeSingle();
  const row = workspace as { slug: string; name: string } | null;
  if (!row) return null;

  return { workspaceName: row.name, workspaceSlug: row.slug, role: invitation.role };
}

export async function acceptInvitation(
  _prev: AcceptState,
  formData: FormData,
): Promise<AcceptState> {
  const token = formData.get("token");
  if (typeof token !== "string" || token.length === 0) return { error: GENERIC_FAILURE };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/invite/${encodeURIComponent(token)}`);

  const admin = createAdminClient();
  const { data } = await admin
    .from("workspace_invitation")
    .select("id, workspace_id, email, role, expires_at, accepted_at")
    .eq("token_hash", sha256Hex(token))
    .maybeSingle();

  const invitation = data as InvitationRow | null;
  if (!invitation || invitation.accepted_at) return { error: GENERIC_FAILURE };
  if (Date.parse(invitation.expires_at) <= Date.now()) return { error: GENERIC_FAILURE };
  if (invitation.email.toLowerCase() !== user.email?.toLowerCase()) {
    return {
      error: `This invitation was sent to ${invitation.email}. Sign in with that account to accept it.`,
    };
  }

  const { error: memberError } = await admin
    .from("workspace_member")
    .upsert(
      { workspace_id: invitation.workspace_id, user_id: user.id, role: invitation.role },
      { onConflict: "workspace_id,user_id" },
    );
  if (memberError) return { error: memberError.message };

  // Single use: mark it accepted only after the membership exists.
  const { error: acceptError } = await admin
    .from("workspace_invitation")
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq("id", invitation.id)
    .is("accepted_at", null);
  if (acceptError) return { error: acceptError.message };

  const { data: workspace } = await admin
    .from("workspace")
    .select("slug")
    .eq("id", invitation.workspace_id)
    .maybeSingle();

  redirect(`/${(workspace as { slug: string } | null)?.slug ?? ""}`);
}
