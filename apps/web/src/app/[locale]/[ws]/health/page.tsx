import { formatDecisionRef } from "@dex/core";
import { notFound } from "next/navigation";
import { extendReview, reaffirmDecision } from "@/actions/health";
import { CopyLink } from "@/components/copy-link";
import { Link } from "@/components/link";
import { QuickAddTrigger } from "@/components/quick-add-trigger";
import { buttonClass, Docket, primaryButtonClass, Rule, SectionLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { appUrl } from "@/lib/app-url";
import { type Fmt, relationLabel } from "@/lib/format";
import { buildHealthReport, type HealthRow, healthToMarkdown } from "@/lib/health";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// The state-of-the-archive report you open before a meeting (DESIGN §8). Figures are set
// as marginalia, not as scoreboard tiles: the answer is in the lists underneath, and the
// expired workarounds come first because they are what bites.

/** A tally in the margin. Zero is faint; anything else is inked in its own colour. */
function Figure({
  label,
  value,
  href,
  ink,
}: {
  label: string;
  value: number;
  href: string;
  ink: string;
}) {
  const body = (
    <>
      <dt className="margin-note text-ink-soft">{label}</dt>
      <dd className={`font-mono text-base tabular-nums ${value ? ink : "text-ink-soft"}`}>
        {value}
      </dd>
    </>
  );
  return value ? (
    <Link href={href} className="block transition-colors hover:text-stamp">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  );
}

function LedgerRow({
  ws,
  row,
  note,
  detail,
  children,
}: {
  ws: string;
  row: HealthRow;
  note?: string;
  detail?: string;
  children?: React.ReactNode;
}) {
  const href = `/${ws}/d/${formatDecisionRef(row.number)}`;
  return (
    <li className="ledger-row">
      <div className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-0.5">
        <Link href={href} prefetch={false} className="transition-colors hover:text-stamp">
          <Docket>{formatDecisionRef(row.number)}</Docket>
        </Link>
        {note ? <span className="margin-note text-ink-soft">{note}</span> : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <Link
            href={href}
            prefetch={false}
            className="font-display text-[1.0625rem] leading-snug transition-colors hover:text-stamp"
          >
            {row.title}
          </Link>
          {detail ? <p className="mt-1 text-sm text-ink-soft">{detail}</p> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

export default async function HealthPage({
  params,
}: {
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const fmt: Fmt = { locale, dict: await getDictionary(locale) };
  const dict = fmt.dict.health;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const report = await buildHealthReport(supabase, workspace.id);
  // The summary leaves the product through the clipboard, so it is written in the language
  // the page is being read in, not in a server-side default.
  const markdown = healthToMarkdown(
    report,
    appUrl(),
    workspace.slug,
    fmt.dict.output.healthSummary,
  );
  const asOf = new Date().toISOString().slice(0, 10);

  const sections: Array<{
    id: string;
    title: string;
    rows: HealthRow[];
    note?: (r: HealthRow) => string | undefined;
    detail?: (r: HealthRow) => string | undefined;
    actions?: boolean;
  }> = [
    {
      id: "overdue",
      title: dict.sections.overdue,
      rows: report.overdue,
      note: (r) => (r.reviewBy ? dict.notes.due(r.reviewBy) : undefined),
      actions: true,
    },
    {
      id: "challenged",
      title: dict.sections.challenged,
      rows: report.challenged,
      note: (r) => (r.ageDays === undefined ? undefined : dict.notes.open(r.ageDays)),
    },
    {
      id: "consequences",
      title: dict.sections.consequences,
      rows: report.consequences,
      note: (r) => (r.ageDays === undefined ? undefined : dict.notes.ago(r.ageDays)),
      detail: (r) => r.detail,
    },
    { id: "no-evidence", title: dict.sections.noEvidence, rows: report.noEvidence },
    {
      id: "stale",
      title: dict.sections.stale,
      rows: report.staleAgreements,
      note: (r) => (r.ageDays === undefined ? dict.notes.never : dict.notes.ago(r.ageDays)),
    },
  ];

  const total =
    report.overdue.length +
    report.challenged.length +
    report.consequences.length +
    report.noEvidence.length +
    report.conflicts.length +
    report.staleAgreements.length;

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 pb-28 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="margin-note text-ink-soft">{dict.eyebrow(asOf)}</p>
          <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">
            {dict.title(workspace.name)}
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-ink-soft">{dict.intro}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CopyLink url={markdown} label={dict.copySummary} className={primaryButtonClass} />
          {/* Health's own door to capture, so the floating button — which sat on top of a
              consequence on a phone — is not needed on this page at any width. */}
          <QuickAddTrigger className={buttonClass} />
        </div>
      </header>

      <Rule className="mt-6" />
      <dl className="flex flex-wrap gap-x-8 gap-y-4 py-4">
        <Figure
          label={dict.figures.overdue}
          value={report.overdue.length}
          href="#overdue"
          ink="text-ink-challenged"
        />
        <Figure
          label={dict.figures.challenged}
          value={report.challenged.length}
          href="#challenged"
          ink="text-ink-challenged"
        />
        <Figure
          label={dict.figures.consequences}
          value={report.consequences.length}
          href="#consequences"
          ink="text-ink-decided"
        />
        <Figure
          label={dict.figures.noEvidence}
          value={report.noEvidence.length}
          href="#no-evidence"
          ink="text-ink-soft"
        />
        <Figure
          label={dict.figures.stale}
          value={report.staleAgreements.length}
          href="#stale"
          ink="text-ink-soft"
        />
        <Figure
          label={dict.figures.conflicts}
          value={report.conflicts.length}
          href="#conflicts"
          ink="text-ink-challenged"
        />
      </dl>
      <Rule />

      {total === 0 ? (
        <p className="mt-8 font-display text-lg text-ink-soft">{dict.allClear}</p>
      ) : (
        <div className="mt-8 space-y-10">
          {sections.map((section) =>
            section.rows.length ? (
              <section key={section.id} id={section.id} className="scroll-mt-6">
                <SectionLabel>
                  {section.title} · {section.rows.length}
                </SectionLabel>
                <ul>
                  {section.rows.map((row) => (
                    <LedgerRow
                      key={row.id}
                      ws={workspace.slug}
                      row={row}
                      note={section.note?.(row)}
                      detail={section.detail?.(row)}
                    >
                      {section.actions ? (
                        <div className="flex shrink-0 gap-2">
                          <form action={reaffirmDecision}>
                            <input type="hidden" name="decisionId" value={row.id} />
                            <input type="hidden" name="ws" value={workspace.slug} />
                            <button type="submit" className={buttonClass}>
                              {dict.actions.revalidate}
                            </button>
                          </form>
                          <form action={extendReview}>
                            <input type="hidden" name="decisionId" value={row.id} />
                            <input type="hidden" name="ws" value={workspace.slug} />
                            <input type="hidden" name="days" value="30" />
                            <button type="submit" className={buttonClass}>
                              {dict.actions.extend}
                            </button>
                          </form>
                        </div>
                      ) : null}
                    </LedgerRow>
                  ))}
                </ul>
              </section>
            ) : null,
          )}

          {report.conflicts.length ? (
            <section id="conflicts" className="scroll-mt-6">
              <SectionLabel>
                {dict.sections.conflicts} · {report.conflicts.length}
              </SectionLabel>
              <ul>
                {report.conflicts.map((c) => (
                  <li key={`${c.a.id}-${c.b.id}`} className="ledger-row">
                    <div className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-0.5">
                      <Link
                        href={`/${workspace.slug}/d/${formatDecisionRef(c.a.number)}`}
                        prefetch={false}
                        className="transition-colors hover:text-stamp"
                      >
                        <Docket>{formatDecisionRef(c.a.number)}</Docket>
                      </Link>
                      <Link
                        href={`/${workspace.slug}/d/${formatDecisionRef(c.b.number)}`}
                        prefetch={false}
                        className="transition-colors hover:text-stamp"
                      >
                        <Docket>{formatDecisionRef(c.b.number)}</Docket>
                      </Link>
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-[1.0625rem] leading-snug">
                        {c.a.title}
                        {/* The same word the canvas draws on that edge, from one source. */}
                        <span className="text-ink-soft">
                          {" "}
                          {relationLabel("conflicts_with", "outgoing", fmt)}{" "}
                        </span>
                        {c.b.title}
                      </p>
                      {c.note ? <p className="mt-1 text-sm text-ink-soft">{c.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
