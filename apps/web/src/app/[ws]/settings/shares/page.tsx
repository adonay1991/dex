import { formatDecisionRef } from "@dex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { revokeShareLink } from "@/actions/share";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// The panel that creates share links promises they are revocable here — so here they are.
// A leaked link must be killable without opening a SQL client.

function fmt(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export default async function SharesPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data: links } = await supabase
    .from("share_link")
    .select(
      "id, token_prefix, created_at, expires_at, revoked_at, decision:decision_id(number, title)",
    )
    .eq("workspace_id", workspace.id)
    .order("created_at", { ascending: false });

  const rows = links ?? [];
  const now = Date.now();

  return (
    <div className="p-6">
      <h1 className="text-lg font-semibold">Share links</h1>
      <p className="mt-0.5 mb-5 text-sm text-neutral-500">
        Read-only links to a single decision for people without an account. Revoking one takes
        effect immediately.
      </p>

      {rows.length === 0 ? (
        <p className="text-sm text-neutral-500">
          No share links yet. Create one from a decision’s “Share externally” panel.
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((link) => {
            const decision = link.decision as unknown as { number: number; title: string } | null;
            const expired = Date.parse(link.expires_at) < now;
            const dead = Boolean(link.revoked_at) || expired;
            return (
              <li
                key={link.id}
                className="flex items-center justify-between gap-4 rounded-lg border border-neutral-800 p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-neutral-500">
                    <code className="text-neutral-400">{link.token_prefix}…</code>
                    <span>created {fmt(link.created_at)}</span>
                    <span>· {expired ? "expired" : `expires ${fmt(link.expires_at)}`}</span>
                    {link.revoked_at ? (
                      <span className="text-red-400">· revoked</span>
                    ) : expired ? null : (
                      <span className="text-emerald-400">· active</span>
                    )}
                  </div>
                  {decision ? (
                    <Link
                      href={`/${workspace.slug}/d/${formatDecisionRef(decision.number)}`}
                      prefetch={false}
                      className="mt-1 block truncate text-sm hover:underline"
                    >
                      {formatDecisionRef(decision.number)} {decision.title}
                    </Link>
                  ) : (
                    <p className="mt-1 text-sm text-neutral-500">(decision deleted)</p>
                  )}
                </div>
                {dead ? null : (
                  <form action={revokeShareLink}>
                    <input type="hidden" name="shareId" value={link.id} />
                    <button
                      type="submit"
                      className="shrink-0 rounded border border-neutral-700 px-2 py-1 text-xs hover:border-red-400 hover:text-red-300"
                    >
                      Revoke
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
