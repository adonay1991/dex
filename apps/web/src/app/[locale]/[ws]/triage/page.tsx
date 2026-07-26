import type { DecisionType } from "@dex/core";
import { formatDecisionRef } from "@dex/core";
import { notFound } from "next/navigation";
import { discardDraft, promoteAllDrafts, promoteDraft } from "@/actions/triage";
import { Link } from "@/components/link";
import { buttonClass, Docket, primaryButtonClass, StatusMark, TypeLabel } from "@/components/ui";
import { relativeAge } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Agent captures are born `draft` (contract §4.8): this queue is where a human turns
// them into decisions — the one gesture the model never performs on its own. Until then
// they are ruled in pencil: filed, but not yet inked into the record.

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
      // Composite foreign keys must be embedded by TABLE name; embedding by column
      // (`project:project_id`) fails with PGRST200 and silently returns no rows.
      "id, number, title, statement, decision_type, captured_via, created_at, project(slug, name), author:created_by(display_name)",
    )
    .eq("workspace_id", workspace.id)
    .eq("status", "draft")
    .order("created_at", { ascending: false });

  const rows = drafts ?? [];

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 pb-28 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="margin-note text-ink-soft">Unfiled · {rows.length}</p>
          <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">Triage</h1>
          <p className="mt-1.5 max-w-lg text-sm text-ink-soft">
            Captures from agents and the CLI land here as drafts. Promoting one is the human gesture
            that puts it on the record.
          </p>
        </div>
        {rows.length > 1 ? (
          <form action={promoteAllDrafts}>
            <input type="hidden" name="ws" value={workspace.slug} />
            <button type="submit" className={buttonClass}>
              Promote all {rows.length}
            </button>
          </form>
        ) : null}
      </header>

      {rows.length === 0 ? (
        <p className="mt-10 font-display text-lg text-ink-soft">
          Nothing waiting. Drafts captured by an agent — or with{" "}
          <code className="font-mono text-base">--draft</code> — appear here.
        </p>
      ) : (
        <ul className="mt-8">
          {rows.map((d) => {
            const project = d.project as unknown as { slug: string; name: string } | null;
            const author = d.author as unknown as { display_name: string } | null;
            return (
              <li key={d.id} className="ledger-row border-dashed">
                <div className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-0.5">
                  <Docket>{formatDecisionRef(d.number)}</Docket>
                  <span className="margin-note text-ink-soft">{relativeAge(d.created_at)}</span>
                </div>

                <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <Link
                      href={`/${workspace.slug}/d/${formatDecisionRef(d.number)}`}
                      prefetch={false}
                      className="font-display text-[1.0625rem] leading-snug transition-colors hover:text-stamp"
                    >
                      {d.title}
                    </Link>
                    {d.statement ? (
                      <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{d.statement}</p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <StatusMark status="draft" />
                      <TypeLabel type={d.decision_type as DecisionType} />
                      <span className="margin-note text-ink-soft">via {d.captured_via}</span>
                      {author ? (
                        <span className="margin-note text-ink-soft">by {author.display_name}</span>
                      ) : null}
                      {project ? (
                        <span className="margin-note text-ink-soft">{project.name}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <form action={promoteDraft}>
                      <input type="hidden" name="decisionId" value={d.id} />
                      <input type="hidden" name="ws" value={workspace.slug} />
                      <button type="submit" className={primaryButtonClass}>
                        Promote to decided
                      </button>
                    </form>
                    <form action={discardDraft}>
                      <input type="hidden" name="decisionId" value={d.id} />
                      <input type="hidden" name="ws" value={workspace.slug} />
                      <button
                        type="submit"
                        className="rounded-[3px] px-1 py-1.5 text-xs text-ink-soft transition-colors hover:text-ink-challenged"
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
