import { notFound, redirect } from "next/navigation";
import { SectionLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { getDictionary } from "@/i18n/get-dictionary";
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

const revokeButtonClass =
  "inline-flex items-center rounded-[3px] border border-paper-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-ink-challenged hover:text-ink-challenged";

function invitationState(
  invitation: InvitationRow,
  copy: Dictionary["settings"]["members"],
): {
  mark: string;
  label: string;
  ink: string;
} {
  if (invitation.accepted_at) {
    return { mark: "●", label: copy.stateAccepted, ink: "text-ink-decided" };
  }
  if (Date.parse(invitation.expires_at) <= Date.now()) {
    return { mark: "◌", label: copy.stateExpired, ink: "text-ink-closed" };
  }
  return { mark: "○", label: copy.statePending, ink: "text-ink-draft" };
}

export default async function MembersPage({
  params,
}: {
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const copy = (await getDictionary(locale)).settings.members;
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
    <div className="space-y-10">
      <section>
        <SectionLabel>{copy.heading(workspace.name)}</SectionLabel>
        {members.length === 0 ? (
          <p className="font-display text-ink-soft">{copy.restricted}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] text-left text-sm">
              <thead>
                <tr className="border-b border-paper-line">
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                    {copy.columnName}
                  </th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                    {copy.columnRole}
                  </th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                    {copy.columnSince}
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.user_id} className="border-b border-paper-line">
                    <td className="py-2.5 pr-3">
                      {nameById.get(member.user_id) ?? "—"}
                      {member.user_id === user.id ? (
                        <span className="margin-note text-ink-soft ml-2">{copy.you}</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-ink-soft">{member.role}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft">
                      {member.created_at.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isAdmin ? (
        <>
          <section>
            <SectionLabel>{copy.inviteHeading}</SectionLabel>
            <p className="mb-4 max-w-xl text-sm text-ink-soft">{copy.inviteIntro}</p>
            <InviteForm workspaceSlug={workspace.slug} />
          </section>

          <section>
            <SectionLabel>{copy.invitationsHeading}</SectionLabel>
            {invitations.length === 0 ? (
              <p className="font-display text-ink-soft">{copy.invitationsEmpty}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-paper-line">
                      <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                        {copy.columnEmail}
                      </th>
                      <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                        {copy.columnRole}
                      </th>
                      <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                        {copy.columnExpires}
                      </th>
                      <th className="margin-note text-ink-soft py-2 pr-3 font-normal">
                        {copy.columnState}
                      </th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {invitations.map((invitation) => {
                      const state = invitationState(invitation, copy);
                      return (
                        <tr key={invitation.id} className="border-b border-paper-line">
                          <td className="py-2.5 pr-3">{invitation.email}</td>
                          <td className="py-2.5 pr-3 text-ink-soft">{invitation.role}</td>
                          <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft">
                            {invitation.expires_at.slice(0, 10)}
                          </td>
                          <td className={`py-2.5 pr-3 whitespace-nowrap ${state.ink}`}>
                            <span aria-hidden="true">{state.mark}</span> {state.label}
                          </td>
                          <td className="py-2.5 text-right">
                            {invitation.accepted_at ? null : (
                              <form action={revokeInvitation}>
                                <input type="hidden" name="invitationId" value={invitation.id} />
                                <input type="hidden" name="workspaceSlug" value={workspace.slug} />
                                <button type="submit" className={revokeButtonClass}>
                                  {copy.revoke}
                                </button>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
