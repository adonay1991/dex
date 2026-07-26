import { formatDecisionRef } from "@dex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { extendReview, reaffirmDecision } from "@/actions/health";
import { CopyLink } from "@/components/copy-link";
import { appUrl } from "@/lib/app-url";
import { buildHealthReport, type HealthRow, healthToMarkdown } from "@/lib/health";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-neutral-800 p-3">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-0.5 text-[11px] uppercase tracking-wide text-neutral-500">{label}</div>
    </div>
  );
}

function Row({
  ws,
  row,
  detail,
  children,
}: {
  ws: string;
  row: HealthRow;
  detail?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 border-b border-neutral-900 py-2 last:border-0">
      <Link
        href={`/${ws}/d/${formatDecisionRef(row.number)}`}
        prefetch={false}
        className="shrink-0 font-mono text-xs text-neutral-400 hover:text-neutral-100"
      >
        {formatDecisionRef(row.number)}
      </Link>
      <div className="min-w-0 flex-1">
        <Link
          href={`/${ws}/d/${formatDecisionRef(row.number)}`}
          prefetch={false}
          className="block truncate text-sm hover:underline"
        >
          {row.title}
        </Link>
        {detail ? <p className="mt-0.5 line-clamp-2 text-xs text-neutral-500">{detail}</p> : null}
      </div>
      {children}
    </li>
  );
}

export default async function HealthPage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const report = await buildHealthReport(supabase, workspace.id);
  const markdown = healthToMarkdown(report, appUrl(), workspace.slug);

  const sections: Array<[string, HealthRow[], ((r: HealthRow) => string | undefined)?, boolean?]> =
    [
      [
        "⌛ Workarounds past review date",
        report.overdue,
        (r) => `review was due ${r.reviewBy}`,
        true,
      ],
      [
        "⚠ Challenged, awaiting resolution",
        report.challenged,
        (r) => (r.ageDays !== undefined ? `open for ${r.ageDays}d` : undefined),
      ],
      ["▣ Consequences observed — last 90 days", report.consequences, (r) => r.detail],
      ["∅ Decided without evidence", report.noEvidence],
      ["◷ Stale agreements — not revalidated in 6 months", report.staleAgreements],
    ];

  return (
    <div className="p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Health — {workspace.name}</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            What is at risk, what expired, and where the receipts are.
          </p>
        </div>
        <CopyLink url={markdown} label="Copy as summary" />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Tile label="Review overdue" value={report.overdue.length} />
        <Tile label="Challenged" value={report.challenged.length} />
        <Tile label="Consequences 90d" value={report.consequences.length} />
        <Tile label="No evidence" value={report.noEvidence.length} />
        <Tile label="Conflicts" value={report.conflicts.length} />
      </div>

      <div className="space-y-6">
        {sections.map(([title, rows, detail, withActions]) =>
          rows.length ? (
            <section key={title}>
              <h2 className="mb-1 text-sm font-medium text-neutral-300">
                {title} <span className="text-neutral-600">({rows.length})</span>
              </h2>
              <ul>
                {rows.map((row) => (
                  <Row key={row.id} ws={workspace.slug} row={row} detail={detail?.(row)}>
                    {withActions ? (
                      <div className="flex shrink-0 gap-1">
                        <form action={reaffirmDecision}>
                          <input type="hidden" name="decisionId" value={row.id} />
                          <input type="hidden" name="ws" value={workspace.slug} />
                          <button
                            type="submit"
                            className="rounded border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-400"
                          >
                            Revalidate
                          </button>
                        </form>
                        <form action={extendReview}>
                          <input type="hidden" name="decisionId" value={row.id} />
                          <input type="hidden" name="ws" value={workspace.slug} />
                          <input type="hidden" name="days" value="30" />
                          <button
                            type="submit"
                            className="rounded border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-400"
                          >
                            Extend 30d
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </Row>
                ))}
              </ul>
            </section>
          ) : null,
        )}

        {report.conflicts.length ? (
          <section>
            <h2 className="mb-1 text-sm font-medium text-neutral-300">
              ⇄ Unresolved conflicts{" "}
              <span className="text-neutral-600">({report.conflicts.length})</span>
            </h2>
            <ul>
              {report.conflicts.map((c) => (
                <li
                  key={`${c.a.id}-${c.b.id}`}
                  className="border-b border-neutral-900 py-2 text-sm last:border-0"
                >
                  <Link
                    href={`/${workspace.slug}/d/${formatDecisionRef(c.a.number)}`}
                    prefetch={false}
                    className="font-mono text-xs text-neutral-400 hover:text-neutral-100"
                  >
                    {formatDecisionRef(c.a.number)}
                  </Link>{" "}
                  <span className="text-neutral-600">⇄</span>{" "}
                  <Link
                    href={`/${workspace.slug}/d/${formatDecisionRef(c.b.number)}`}
                    prefetch={false}
                    className="font-mono text-xs text-neutral-400 hover:text-neutral-100"
                  >
                    {formatDecisionRef(c.b.number)}
                  </Link>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    {c.a.title} ⇄ {c.b.title}
                    {c.note ? ` — ${c.note}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {report.overdue.length === 0 &&
        report.challenged.length === 0 &&
        report.consequences.length === 0 &&
        report.noEvidence.length === 0 &&
        report.conflicts.length === 0 &&
        report.staleAgreements.length === 0 ? (
          <p className="text-sm text-neutral-500">
            All clear — no overdue reviews, open challenges or unevidenced decisions.
          </p>
        ) : null}
      </div>
    </div>
  );
}
