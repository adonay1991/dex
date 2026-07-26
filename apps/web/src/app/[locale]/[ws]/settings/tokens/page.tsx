import { notFound, redirect } from "next/navigation";
import { SectionLabel } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { revokeToken } from "./actions";
import { TokenForm } from "./token-form";

interface TokenRow {
  id: string;
  name: string;
  kind: string;
  token_prefix: string;
  scopes: string[];
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

const revokeButtonClass =
  "inline-flex items-center rounded-[3px] border border-paper-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-ink-challenged hover:text-ink-challenged";

function formatDate(value: string | null): string {
  return value ? value.slice(0, 10) : "—";
}

// State is mark + word + ink, never ink alone: these rows get read on a projector.
function tokenState(token: TokenRow): { mark: string; label: string; ink: string } {
  if (token.revoked_at) return { mark: "◌", label: "Revoked", ink: "text-ink-closed" };
  if (Date.parse(token.expires_at) <= Date.now()) {
    return { mark: "⚠", label: "Expired", ink: "text-ink-challenged" };
  }
  return { mark: "●", label: "Active", ink: "text-ink-decided" };
}

export default async function TokensPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data } = await supabase
    .from("api_token")
    .select(
      "id, name, kind, token_prefix, scopes, expires_at, revoked_at, last_used_at, created_at",
    )
    .order("created_at", { ascending: false });
  const tokens = (data as TokenRow[] | null) ?? [];

  return (
    <div className="space-y-10">
      <section>
        <SectionLabel>New token</SectionLabel>
        <p className="mb-4 max-w-xl text-sm text-ink-soft">
          The CLI reads it as <code className="font-mono text-[0.8125rem]">DEX_TOKEN</code>. Agent
          tokens are capture-only and cannot leave this workspace.
        </p>
        <TokenForm workspaceSlug={workspace.slug} />
      </section>

      <section>
        <SectionLabel>Your tokens</SectionLabel>
        {tokens.length === 0 ? (
          <p className="font-display text-ink-soft">No tokens issued yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[38rem] text-left text-sm">
              <thead>
                <tr className="border-b border-paper-line">
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">Name</th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">Prefix</th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">Scopes</th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">Expires</th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal whitespace-nowrap">
                    Last used
                  </th>
                  <th className="margin-note text-ink-soft py-2 pr-3 font-normal">State</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {tokens.map((token) => {
                  const state = tokenState(token);
                  return (
                    <tr key={token.id} className="border-b border-paper-line">
                      <td className="py-2.5 pr-3 whitespace-nowrap">{token.name}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft">
                        {token.token_prefix}…
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft">
                        {token.scopes.join(" ")}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft whitespace-nowrap">
                        {formatDate(token.expires_at)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft whitespace-nowrap">
                        {formatDate(token.last_used_at)}
                      </td>
                      <td className={`py-2.5 pr-3 whitespace-nowrap ${state.ink}`}>
                        <span aria-hidden="true">{state.mark}</span> {state.label}
                      </td>
                      <td className="py-2.5 text-right">
                        {token.revoked_at ? null : (
                          <form action={revokeToken}>
                            <input type="hidden" name="tokenId" value={token.id} />
                            <input type="hidden" name="workspaceSlug" value={workspace.slug} />
                            <button type="submit" className={revokeButtonClass}>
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
          </div>
        )}
      </section>
    </div>
  );
}
