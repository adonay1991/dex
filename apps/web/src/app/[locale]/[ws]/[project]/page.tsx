import {
  type ActorKind,
  DECISION_STATUSES,
  DECISION_TYPES,
  type DecisionEventType,
  type DecisionStatus,
  type DecisionType,
  decisionPath,
  formatDecisionRef,
  isReviewOverdue,
  isTerminal,
} from "@dex/core";
import { notFound } from "next/navigation";
import { ReviewOverdueBadge, StatusBadge, TypeBadge } from "@/components/badges";
import { Link } from "@/components/link";
import { QuickAddTrigger } from "@/components/quick-add-trigger";
import {
  buttonClass,
  Docket,
  fieldClass,
  primaryButtonClass,
  SectionLabel,
  Stamp,
} from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import {
  DECISION_COLUMNS,
  type DecisionRow,
  getProfileNames,
  getProject,
  getWorkspaceBySlug,
  latestEvent,
  revalidatedAt,
  sanitizeSearch,
} from "@/lib/decisions";
import {
  actorLabel,
  eventLabel,
  type Fmt,
  marginDate,
  type RecencyBand,
  recencyBand,
  recencyBandLabel,
  relativeAge,
  statusLabel,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Project timeline (DESIGN §8) as a ledger page: entries under the day they moved, the date
// in the left margin, the docket number over the title, and the pulse (last event, age,
// hand) underneath. Filters live in the URL so a filtered view is pasteable in a chat.

// Kept low on purpose: the pulse query filters with .in(decision_id, …) and a long id
// list would blow past the PostgREST URL budget.
const DECISION_LIMIT = 100;

const BANDS: readonly RecencyBand[] = ["today", "week", "earlier"];

/**
 * The pulse line needs ordering, the event type and whose hand wrote it. `retracts_event_id`
 * is here for the review overlay: a retracted revalidation must not settle a review.
 */
interface PulseEvent {
  id: string;
  decision_id: string;
  seq: number;
  event_type: DecisionEventType;
  occurred_at: string;
  recorded_at: string;
  retracts_event_id: string | null;
  actor_kind: ActorKind;
  actor_user_id: string | null;
  actor_agent: string | null;
}

interface TimelineSearchParams {
  status?: string | string[];
  type?: string | string[];
  q?: string | string[];
}

/** One option of a filter facet: the value that travels in the URL, and its word. */
interface FilterOption {
  value: string;
  label: string;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function pickEnum<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
): T | undefined {
  return allowed.find((option) => option === value);
}

/** The event words are written lower case; the pulse line opens a sentence with one. */
function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function buildHref(base: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * One line of the archive bar: the facet name sits in the same margin as the dates below,
 * the options are read as words, and the one in force is underlined in stamp ink. The
 * words come from the dictionary; the values underneath them are the stored enum, which
 * is what travels in the URL and never changes with the language.
 */
function FilterLine({
  label,
  base,
  active,
  options,
  allLabel,
  paramName,
  current,
}: {
  label: string;
  base: string;
  active: string | undefined;
  options: readonly FilterOption[];
  allLabel: string;
  paramName: "status" | "type";
  current: Record<string, string | undefined>;
}) {
  return (
    <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[var(--ledger-margin)_1fr]">
      <span className="margin-note pt-px">{label}</span>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
        {[undefined, ...options].map((option) => {
          const selected = active === option?.value || (!active && option === undefined);
          return (
            <Link
              key={option?.value ?? "all"}
              href={buildHref(base, { ...current, [paramName]: option?.value })}
              prefetch={false}
              aria-current={selected ? "true" : undefined}
              className={
                selected
                  ? "text-ink underline decoration-stamp decoration-2 underline-offset-4"
                  : "text-ink-faint transition-colors hover:text-ink"
              }
            >
              {option ? option.label : allLabel}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default async function ProjectTimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; ws: string; project: string }>;
  searchParams: Promise<TimelineSearchParams>;
}) {
  const [{ locale, ws, project: projectSlug }, rawSearch] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!isLocale(locale)) notFound();

  const [dict, db] = await Promise.all([getDictionary(locale), createClient()]);
  // The pair every formatter takes: the locale writes the dates, the dictionary the words.
  const fmt: Fmt = { locale, dict };
  const t = dict.timeline;

  const workspace = await getWorkspaceBySlug(db, ws);
  if (!workspace) notFound();
  const project = await getProject(db, workspace.id, projectSlug);
  if (!project) notFound();

  const status = pickEnum<DecisionStatus>(single(rawSearch.status), DECISION_STATUSES);
  const type = pickEnum<DecisionType>(single(rawSearch.type), DECISION_TYPES);
  const q = single(rawSearch.q)?.trim() ?? "";
  const filtered = Boolean(status || type || q);
  const base = `/${ws}/${projectSlug}`;
  const current = { status, type, q: q || undefined };

  let query = db
    .from("decision")
    .select(DECISION_COLUMNS)
    .eq("project_id", project.id)
    .order("updated_at", { ascending: false })
    .limit(DECISION_LIMIT);
  if (status) query = query.eq("status", status);
  if (type) query = query.eq("decision_type", type);
  const search = sanitizeSearch(q);
  if (search) query = query.ilike("title", `%${search}%`);

  const [{ data: decisionData, error }, totals, drafts] = await Promise.all([
    query,
    db.from("decision").select("id", { count: "exact", head: true }).eq("project_id", project.id),
    db
      .from("decision")
      .select("id", { count: "exact", head: true })
      .eq("project_id", project.id)
      .eq("status", "draft"),
  ]);

  const decisions = (decisionData ?? []) as DecisionRow[];

  // Two queries and a merge in JS: the pulse line needs the last event and the event
  // count per decision, and at this scale that beats a view or an N+1 of subqueries.
  const pulse = new Map<
    string,
    { count: number; last: PulseEvent | undefined; revalidated: string | null }
  >();
  let profiles = new Map<string, string>();
  if (decisions.length > 0) {
    const { data: eventData } = await db
      .from("decision_event")
      .select(
        "id, decision_id, seq, event_type, occurred_at, recorded_at, retracts_event_id, actor_kind, actor_user_id, actor_agent",
      )
      .in(
        "decision_id",
        decisions.map((decision) => decision.id),
      )
      .order("occurred_at", { ascending: false })
      .limit(3000);
    const grouped = new Map<string, PulseEvent[]>();
    for (const event of (eventData ?? []) as PulseEvent[]) {
      const list = grouped.get(event.decision_id) ?? [];
      list.push(event);
      grouped.set(event.decision_id, list);
    }
    for (const [decisionId, events] of grouped) {
      pulse.set(decisionId, {
        count: events.length,
        last: latestEvent(events),
        revalidated: revalidatedAt(events),
      });
    }
    profiles = await getProfileNames(
      db,
      [...pulse.values()].flatMap(({ last }) => (last?.actor_user_id ? [last.actor_user_id] : [])),
    );
  }

  // The ledger is ordered by when things happened, not by when the row was touched, so the
  // dates in the margin run monotonically down the page and the bands stay contiguous.
  const entries = decisions
    .map((decision) => {
      const activity = pulse.get(decision.id);
      const at = activity?.last?.occurred_at ?? decision.created_at;
      return { decision, activity, at, band: recencyBand(at) };
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const sections = BANDS.map((band) => ({
    band,
    entries: entries.filter((entry) => entry.band === band),
  })).filter((section) => section.entries.length > 0);

  return (
    // pb-24 keeps the last row clear of the floating quick-add button.
    <div className="mx-auto max-w-4xl px-5 pt-10 pb-24 sm:px-8">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight tracking-tight">{project.name}</h1>
          <p className="mt-1 text-xs text-ink-soft">
            {t.header.onTheRecord(totals.count ?? 0)} · {t.header.drafts(drafts.count ?? 0)}
            {filtered ? ` · ${t.header.shown(decisions.length)}` : null}
          </p>
        </div>
        <QuickAddTrigger className={primaryButtonClass}>
          {dict.common.recordADecision}
        </QuickAddTrigger>
      </header>

      <section
        aria-label={t.filters.aria}
        className="mb-9 space-y-2 border-paper-line border-y py-3"
      >
        <FilterLine
          label={t.filters.status}
          base={base}
          active={status}
          options={DECISION_STATUSES.map((option) => ({
            value: option,
            label: dict.status[option],
          }))}
          allLabel={t.filters.all}
          paramName="status"
          current={current}
        />
        <FilterLine
          label={t.filters.kind}
          base={base}
          active={type}
          options={DECISION_TYPES.map((option) => ({
            value: option,
            label: dict.decisionTypes[option],
          }))}
          allLabel={t.filters.all}
          paramName="type"
          current={current}
        />
        <form
          action={base}
          className="grid gap-x-4 gap-y-1 pt-1 sm:grid-cols-[var(--ledger-margin)_1fr]"
        >
          {status ? <input type="hidden" name="status" value={status} /> : null}
          {type ? <input type="hidden" name="type" value={type} /> : null}
          <label className="margin-note pt-1.5" htmlFor="ledger-search">
            {t.filters.find}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="ledger-search"
              type="search"
              name="q"
              defaultValue={q}
              placeholder={t.filters.searchPlaceholder}
              className={`${fieldClass} max-w-xs`}
            />
            <button type="submit" className={buttonClass}>
              {t.filters.search}
            </button>
            {filtered ? (
              <Link href={base} prefetch={false} className={buttonClass}>
                {t.filters.clear}
              </Link>
            ) : null}
          </div>
        </form>
      </section>

      {error ? (
        <p className="mb-6 border-ink-challenged border-l-2 py-1 pl-3 text-ink-challenged text-sm">
          {error.message}
        </p>
      ) : null}

      {entries.length === 0 ? (
        <div className="border-paper-line border-y border-dashed px-4 py-16 text-center">
          <p className="font-display text-ink-soft text-lg">
            {filtered ? t.empty.filteredTitle : t.empty.title}
          </p>
          <p className="mx-auto mt-2 max-w-sm text-ink-faint text-xs leading-relaxed">
            {filtered ? t.empty.filteredHint : t.empty.hint}
          </p>
          <div className="mt-5 flex justify-center">
            {filtered ? (
              <Link href={base} prefetch={false} className={buttonClass}>
                {t.empty.filteredAction}
              </Link>
            ) : (
              <QuickAddTrigger className={primaryButtonClass}>{t.empty.action}</QuickAddTrigger>
            )}
          </div>
        </div>
      ) : (
        sections.map((section) => (
          <section key={section.band} className="mb-9 last:mb-0">
            <SectionLabel>{recencyBandLabel(section.band, fmt)}</SectionLabel>
            <ul className="border-paper-line border-b">
              {section.entries.map(({ decision, activity, at }) => {
                const last = activity?.last;
                const draft = decision.status === "draft";
                const terminal = isTerminal(decision.status);
                const overdue = isReviewOverdue(
                  decision.status,
                  decision.review_by,
                  activity?.revalidated ?? null,
                );
                return (
                  <li key={decision.id}>
                    <Link
                      href={decisionPath(ws, decision.number)}
                      prefetch={false}
                      className={`ledger-row -mx-2 px-2 transition-colors hover:bg-paper-edge ${
                        draft ? "border-dashed" : ""
                      }`}
                    >
                      <span className="margin-note pt-1 tabular-nums">{marginDate(at, fmt)}</span>
                      <span className="block min-w-0">
                        <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                          <Docket>{formatDecisionRef(decision.number)}</Docket>
                          <TypeBadge type={decision.decision_type} />
                          {/* The stamp carries the closed state on its own; repeating the
                              status mark under it would say the same word twice. */}
                          {terminal ? (
                            <span className="ml-auto inline-block origin-right scale-90">
                              <Stamp>{statusLabel(decision.status, fmt)}</Stamp>
                            </span>
                          ) : null}
                        </span>
                        <span
                          className={`mt-0.5 block font-display text-[1.0625rem] leading-snug ${
                            draft ? "text-ink-soft" : "text-ink"
                          }`}
                        >
                          {decision.title}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-faint text-xs">
                          {terminal ? null : (
                            <>
                              <StatusBadge status={decision.status} />
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="min-w-0 truncate">
                            {last
                              ? `${sentenceCase(eventLabel(last.event_type, fmt))} · ${relativeAge(
                                  last.occurred_at,
                                  fmt,
                                )} · ${actorLabel(last, profiles, fmt)}`
                              : t.pulse.opened(relativeAge(decision.created_at, fmt))}
                          </span>
                          {overdue && decision.review_by ? (
                            <ReviewOverdueBadge reviewBy={decision.review_by} />
                          ) : null}
                          {activity && activity.count > 1 ? (
                            <span className="ml-auto hidden shrink-0 tabular-nums sm:inline">
                              {t.pulse.entryCount(activity.count)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
