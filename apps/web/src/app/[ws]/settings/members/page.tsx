import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { revokeInvitation } from "./actions";
import { InviteForm } from "./invite-form";

interface MemberRow {
  user_id: string;
  role: string;
  created_at: string;
}

interface InvitationRow {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

function invitationState(invitation: InvitationRow): { label: string; className: string } {
  if (invitation.accepted_at) return { label: "accepted", className: "text-emerald-400" };
  if (Date.parse(invitation.expires_at) <= Date.now()) {
    return { label: "expired", className: "text-neutral-500" };
  }
  return { label: "pending", className: "text-amber-400" };
}

export default async function MembersPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data: myMembership } = await supabase
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspace.id)
    .eq("user_id", user.id)
    .maybeSingle();
  const myRole = (myMembership as { role: string } | null)?.role ?? "viewer";
  const isAdmin = myRole === "admin" || myRole === "owner";

  const { data: memberData } = await supabase
    .from("workspace_member")
    .select("user_id, role, created_at")
    .eq("workspace_id", workspace.id)
    .order("created_at");
  const members = (memberData as MemberRow[] | null) ?? [];

  // Two queries instead of an embed: the display name lives behind its own policy
  // (profiles are visible only inside shared workspaces), so it is fetched as itself.
  const { data: profileData } = await supabase
    .from("user_profile")
    .select("id, display_name")
    .in(
      "id",
      members.map((m) => m.user_id),
    );
  const nameById = new Map(
    ((profileData as { id: string; display_name: string }[] | null) ?? []).map((p) => [
      p.id,
      p.display_name,
    ]),
  );

  const { data: invitationData } = isAdmin
    ? await supabase
        .from("workspace_invitation")
        .select("id, email, role, expires_at, accepted_at, created_at")
        .eq("workspace_id", workspace.id)
        .order("created_at", { ascending: false })
    : { data: null };
  const invitations = (invitationData as InvitationRow[] | null) ?? [];

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-sm font-semibold text-neutral-200">Members of {workspace.name}</h2>
        {members.length === 0 ? (
          <p className="text-sm text-neutral-500">
            Only members and above can see the team roster.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-neutral-500">
              <tr className="border-b border-neutral-800">
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Role</th>
                <th className="py-2 font-medium">Since</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.user_id} className="border-b border-neutral-900">
                  <td className="py-2 pr-3">
                    {nameById.get(member.user_id) ?? "—"}
                    {member.user_id === user.id ? (
                      <span className="ml-2 text-xs text-neutral-500">you</span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3 text-neutral-400">{member.role}</td>
                  <td className="py-2 pr-3 text-neutral-400">{member.created_at.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {isAdmin ? (
        <>
          <section>
            <h2 className="text-sm font-semibold text-neutral-200">Invite someone</h2>
            <p className="mt-1 mb-4 text-xs text-neutral-500">
              The link is only shown once — dex stores its hash, not the link.
            </p>
            <InviteForm workspaceSlug={workspace.slug} />
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold text-neutral-200">Invitations</h2>
            {invitations.length === 0 ? (
              <p className="text-sm text-neutral-500">No invitations yet.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-neutral-500">
                  <tr className="border-b border-neutral-800">
                    <th className="py-2 font-medium">Email</th>
                    <th className="py-2 font-medium">Role</th>
                    <th className="py-2 font-medium">Expires</th>
                    <th className="py-2 font-medium">State</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {invitations.map((invitation) => {
                    const state = invitationState(invitation);
                    return (
                      <tr key={invitation.id} className="border-b border-neutral-900">
                        <td className="py-2 pr-3">{invitation.email}</td>
                        <td className="py-2 pr-3 text-neutral-400">{invitation.role}</td>
                        <td className="py-2 pr-3 text-neutral-400">
                          {invitation.expires_at.slice(0, 10)}
                        </td>
                        <td className={`py-2 pr-3 ${state.className}`}>{state.label}</td>
                        <td className="py-2 text-right">
                          {invitation.accepted_at ? null : (
                            <form action={revokeInvitation}>
                              <input type="hidden" name="invitationId" value={invitation.id} />
                              <input type="hidden" name="workspaceSlug" value={workspace.slug} />
                              <button
                                type="submit"
                                className="rounded border border-neutral-700 px-2 py-1 text-xs text-neutral-300 hover:border-red-500 hover:text-red-400"
                              >
                                Revoke
                              </button>
                            </form>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
