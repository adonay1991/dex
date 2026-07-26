import { notFound, redirect } from "next/navigation";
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

function formatDate(value: string | null): string {
  return value ? value.slice(0, 10) : "—";
}

function tokenState(token: TokenRow): { label: string; className: string } {
  if (token.revoked_at) return { label: "revoked", className: "text-neutral-500" };
  if (Date.parse(token.expires_at) <= Date.now()) {
    return { label: "expired", className: "text-amber-400" };
  }
  return { label: "active", className: "text-emerald-400" };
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
    <div className="space-y-8">
      <section>
        <h2 className="text-sm font-semibold text-neutral-200">New token</h2>
        <p className="mt-1 mb-4 text-xs text-neutral-500">
          The CLI reads it as <code className="font-mono">DEX_TOKEN</code>. Agent tokens are
          capture-only and cannot leave this workspace.
        </p>
        <TokenForm workspaceSlug={workspace.slug} />
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-neutral-200">Your tokens</h2>
        {tokens.length === 0 ? (
          <p className="text-sm text-neutral-500">No tokens yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-neutral-500">
              <tr className="border-b border-neutral-800">
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Prefix</th>
                <th className="py-2 font-medium">Kind</th>
                <th className="py-2 font-medium">Scopes</th>
                <th className="py-2 font-medium">Expires</th>
                <th className="py-2 font-medium">Last used</th>
                <th className="py-2 font-medium">State</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {tokens.map((token) => {
                const state = tokenState(token);
                return (
                  <tr key={token.id} className="border-b border-neutral-900">
                    <td className="py-2 pr-3">{token.name}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-neutral-400">
                      {token.token_prefix}…
                    </td>
                    <td className="py-2 pr-3 text-neutral-400">{token.kind}</td>
                    <td className="py-2 pr-3 text-xs text-neutral-400">
                      {token.scopes.join(", ")}
                    </td>
                    <td className="py-2 pr-3 text-neutral-400">{formatDate(token.expires_at)}</td>
                    <td className="py-2 pr-3 text-neutral-400">{formatDate(token.last_used_at)}</td>
                    <td className={`py-2 pr-3 ${state.className}`}>{state.label}</td>
                    <td className="py-2 text-right">
                      {token.revoked_at ? null : (
                        <form action={revokeToken}>
                          <input type="hidden" name="tokenId" value={token.id} />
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
    </div>
  );
}
