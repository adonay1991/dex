import type { DecisionType } from "@dex/core";
import { formatDecisionRef } from "@dex/core";
import { notFound } from "next/navigation";
import { discardDraft, promoteAllDrafts, promoteDraft } from "@/actions/triage";
import { Link } from "@/components/link";
import { buttonClass, Docket, primaryButtonClass, StatusMark, TypeLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { type Fmt, relativeAge } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Agent captures are born `draft` (contract §4.8): this queue is where a human turns
// them into decisions — the one gesture the model never performs on its own. Until then
// they are ruled in pencil: filed, but not yet inked into the record.

export default async function TriagePage({
  params,
}: {
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const fmt: Fmt = { locale, dict: await getDictionary(locale) };
  const dict = fmt.dict.health.triage;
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
      "id, number, title, statement, decision_type, captured_via, created_at, work_unit_ref, project(slug, name), author:created_by(display_name)",
    )
    .eq("workspace_id", workspace.id)
    .eq("status", "draft")
    .order("created_at", { ascending: false });

  const rows = drafts ?? [];
  // Promoting needs a unit of work (proposal 2026-12-03, C7): only these can go in one click,
  // and the bulk action counts — and promotes — exactly these.
  const ready = rows.filter((d) => d.work_unit_ref !== null);

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 pb-28 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="margin-note text-ink-soft">{dict.eyebrow(rows.length)}</p>
          <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">{dict.title}</h1>
          <p className="mt-1.5 max-w-lg text-sm text-ink-soft">{dict.intro}</p>
        </div>
        {ready.length > 1 ? (
          <form action={promoteAllDrafts}>
            <input type="hidden" name="ws" value={workspace.slug} />
            <input type="hidden" name="path" value={`/${locale}/${ws}/triage`} />
            <button type="submit" className={buttonClass}>
              {dict.promoteAll(ready.length)}
            </button>
          </form>
        ) : null}
      </header>

      {rows.length === 0 ? (
        <p className="mt-10 font-display text-lg text-ink-soft">
          {dict.emptyBeforeFlag} <code className="font-mono text-base">--draft</code>
          {dict.emptyAfterFlag}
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
                  <span className="margin-note text-ink-soft">
                    {relativeAge(d.created_at, fmt)}
                  </span>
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
                      <span className="margin-note text-ink-soft">{dict.via(d.captured_via)}</span>
                      {author ? (
                        <span className="margin-note text-ink-soft">
                          {dict.by(author.display_name)}
                        </span>
                      ) : null}
                      {project ? (
                        <span className="margin-note text-ink-soft">{project.name}</span>
                      ) : null}
                      {d.work_unit_ref ? (
                        <span className="margin-note font-mono text-ink-soft">
                          {d.work_unit_ref}
                        </span>
                      ) : (
                        <span className="margin-note text-ink-challenged">{dict.noWorkUnit}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    {d.work_unit_ref ? (
                      <form action={promoteDraft}>
                        <input type="hidden" name="decisionId" value={d.id} />
                        <input type="hidden" name="path" value={`/${locale}/${ws}/triage`} />
                        <button type="submit" className={primaryButtonClass}>
                          {dict.promote}
                        </button>
                      </form>
                    ) : (
                      <Link
                        href={`/${workspace.slug}/d/${formatDecisionRef(d.number)}`}
                        prefetch={false}
                        className={buttonClass}
                      >
                        {dict.setWorkUnit}
                      </Link>
                    )}
                    <form action={discardDraft}>
                      <input type="hidden" name="decisionId" value={d.id} />
                      <input type="hidden" name="path" value={`/${locale}/${ws}/triage`} />
                      <button
                        type="submit"
                        className="rounded-[3px] px-1 py-1.5 text-xs text-ink-soft transition-colors hover:text-ink-challenged"
                      >
                        {dict.discard}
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
