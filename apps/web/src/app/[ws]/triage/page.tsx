import { formatDecisionRef } from "@dex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { discardDraft, promoteAllDrafts, promoteDraft } from "@/actions/triage";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Agent captures are born `draft` (contract §4.8): this queue is where a human turns
// them into decisions — the one gesture the model never performs on its own.

function relativeAge(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "1d ago";
  return `${days}d ago`;
}

export default async function TriagePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data: drafts } = await supabase
    .from("decision")
    .select(
      "id, number, title, statement, decision_type, captured_via, created_at, project:project_id(slug, name)",
    )
    .eq("workspace_id", workspace.id)
    .eq("status", "draft")
    .order("created_at", { ascending: false });

  const rows = drafts ?? [];

  return (
    <div className="p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Triage — {workspace.name}</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            Drafts awaiting a human gesture. Captures from agents and the CLI land here.
          </p>
        </div>
        {rows.length > 1 ? (
          <form action={promoteAllDrafts}>
            <input type="hidden" name="ws" value={workspace.slug} />
            <button
              type="submit"
              className="rounded-md border border-neutral-700 px-2.5 py-1.5 text-xs hover:border-neutral-400"
            >
              Promote all ({rows.length})
            </button>
          </form>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-neutral-500">
          Nothing to review. Drafts captured by agents (or with <code>--draft</code>) show up here.
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((d) => {
            const project = d.project as unknown as { slug: string; name: string } | null;
            return (
              <li
                key={d.id}
                className="rounded-lg border border-neutral-800 p-3 hover:border-neutral-700"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-neutral-500">
                      <span className="font-mono">{formatDecisionRef(d.number)}</span>
                      <span className="rounded border border-neutral-700 px-1.5 py-0.5 uppercase">
                        {d.decision_type}
                      </span>
                      <span>via {d.captured_via}</span>
                      <span>· {relativeAge(d.created_at)}</span>
                      {project ? <span>· {project.name}</span> : null}
                    </div>
                    <Link
                      href={`/${workspace.slug}/d/${formatDecisionRef(d.number)}`}
                      prefetch={false}
                      className="mt-1 block text-sm font-medium hover:underline"
                    >
                      {d.title}
                    </Link>
                    {d.statement ? (
                      <p className="mt-1 line-clamp-2 text-xs text-neutral-400">{d.statement}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <form action={promoteDraft}>
                      <input type="hidden" name="decisionId" value={d.id} />
                      <input type="hidden" name="ws" value={workspace.slug} />
                      <button
                        type="submit"
                        className="rounded border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-400"
                      >
                        Promote to decided
                      </button>
                    </form>
                    <form action={discardDraft}>
                      <input type="hidden" name="decisionId" value={d.id} />
                      <input type="hidden" name="ws" value={workspace.slug} />
                      <button
                        type="submit"
                        className="rounded border border-neutral-800 px-2 py-1 text-xs text-neutral-500 hover:border-neutral-600 hover:text-neutral-300"
                      >
                        Discard
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
