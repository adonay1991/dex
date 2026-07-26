"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getRequestDictionary } from "@/i18n/server";
import { generateInvitationToken } from "@/lib/api/token-crypto";
import { appUrl } from "@/lib/app-url";
import { createClient } from "@/lib/supabase/server";

// Invitations are created with the SESSION client on purpose: the "admins create
// invitations" policy is the authorization check. Only the acceptance step needs the
// admin client, because the invitee is not a member yet (see /invite/[token]).

/** Built per request: the validation messages are read by a person, so they are translated. */
function inviteSchema(copy: { emailRequired: string }) {
  return z.object({
    email: z.email({ error: copy.emailRequired }),
    role: z.enum(["admin", "member", "viewer"]),
    workspaceSlug: z.string().min(1),
  });
}

export interface InviteState {
  error?: string;
  /** Shown once: only the hash is stored, so the link cannot be rebuilt later. */
  inviteUrl?: string;
  email?: string;
}

export async function inviteMember(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const { errors } = (await getRequestDictionary()).settings.members;
  const parsed = inviteSchema(errors).safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    workspaceSlug: formData.get("workspaceSlug"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? errors.invalidInput };
  const { email, role, workspaceSlug } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: errors.notSignedIn };

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", workspaceSlug)
    .maybeSingle();
  if (!workspace) return { error: errors.workspaceNotFound };

  const invitation = generateInvitationToken();
  const { error } = await supabase.from("workspace_invitation").insert({
    workspace_id: workspace.id,
    email,
    role,
    token_hash: invitation.hash,
    invited_by: user.id,
    expires_at: invitation.expiresAt,
  });
  if (error) {
    if (error.code === "23505") return { error: errors.alreadyPending };
    return { error: error.message };
  }

  revalidatePath(`/${workspaceSlug}/settings/members`);
  return {
    inviteUrl: `${appUrl()}/invite/${invitation.plaintext}`,
    email,
  };
}

export async function revokeInvitation(formData: FormData): Promise<void> {
  // This one throws instead of returning state, so its message is read on the error page —
  // which makes it as much reader-facing copy as anything on the form.
  const { errors } = (await getRequestDictionary()).settings.members;
  const id = formData.get("invitationId");
  const workspaceSlug = formData.get("workspaceSlug");
  if (typeof id !== "string" || typeof workspaceSlug !== "string") {
    throw new Error(errors.revokeMalformed);
  }

  const supabase = await createClient();
  // RLS filters rows instead of raising, so a delete the policy refuses comes back as
  // `error: null` having deleted nothing: the returned rows are the only proof the
  // invitation link is really dead.
  const { data, error } = await supabase
    .from("workspace_invitation")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw new Error(errors.revokeFailed(error.message));
  if (!data?.length) {
    // A delete that matched nothing is either the goal already met (someone else revoked
    // it, or this tab is stale) or a refusal that leaves the link alive. The reader's role
    // separates them: an admin who sees no row is looking at something already gone.
    const { data: workspace } = await supabase
      .from("workspace")
      .select("id")
      .eq("slug", workspaceSlug)
      .maybeSingle();
    const { data: membership } = workspace
      ? await supabase
          .from("workspace_member")
          .select("role")
          .eq("workspace_id", (workspace as { id: string }).id)
          .maybeSingle()
      : { data: null };
    const role = (membership as { role: string } | null)?.role;
    if (role !== "admin" && role !== "owner") {
      throw new Error(errors.revokeNotAdmin);
    }
  }

  revalidatePath(`/${workspaceSlug}/settings/members`);
}
