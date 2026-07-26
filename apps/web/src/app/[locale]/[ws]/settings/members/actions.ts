"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generateInvitationToken } from "@/lib/api/token-crypto";
import { appUrl } from "@/lib/app-url";
import { createClient } from "@/lib/supabase/server";

// Invitations are created with the SESSION client on purpose: the "admins create
// invitations" policy is the authorization check. Only the acceptance step needs the
// admin client, because the invitee is not a member yet (see /invite/[token]).

const inviteSchema = z.object({
  email: z.email({ error: "a valid email is required" }),
  role: z.enum(["admin", "member", "viewer"]),
  workspaceSlug: z.string().min(1),
});

export interface InviteState {
  error?: string;
  /** Shown once: only the hash is stored, so the link cannot be rebuilt later. */
  inviteUrl?: string;
  email?: string;
}

export async function inviteMember(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = inviteSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    workspaceSlug: formData.get("workspaceSlug"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "invalid input" };
  const { email, role, workspaceSlug } = parsed.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "not signed in" };

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", workspaceSlug)
    .maybeSingle();
  if (!workspace) return { error: "workspace not found" };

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
    if (error.code === "23505") {
      return { error: "an invitation for that email is already pending — revoke it first" };
    }
    return { error: error.message };
  }

  revalidatePath(`/${workspaceSlug}/settings/members`);
  return {
    inviteUrl: `${appUrl()}/invite/${invitation.plaintext}`,
    email,
  };
}

export async function revokeInvitation(formData: FormData): Promise<void> {
  const id = formData.get("invitationId");
  const workspaceSlug = formData.get("workspaceSlug");
  if (typeof id !== "string" || typeof workspaceSlug !== "string") {
    throw new Error("could not revoke the invitation: malformed request");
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
  if (error) throw new Error(`could not revoke the invitation: ${error.message}`);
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
      throw new Error("could not revoke the invitation: you are not an admin of this workspace");
    }
  }

  revalidatePath(`/${workspaceSlug}/settings/members`);
}
