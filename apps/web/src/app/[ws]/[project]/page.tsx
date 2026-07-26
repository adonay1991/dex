import {
  DECISION_STATUSES,
  DECISION_TYPES,
  type DecisionEventType,
  type DecisionStatus,
  type DecisionType,
  decisionPath,
  formatDecisionRef,
} from "@dex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewOverdueBadge, StatusBadge, TypeBadge } from "@/components/badges";
import { inputClass } from "@/components/form-styles";
import { QuickAddTrigger } from "@/components/quick-add-trigger";
import {
  DECISION_COLUMNS,
  type DecisionRow,
  getProject,
  getWorkspaceBySlug,
  latestEvent,
  sanitizeSearch,
} from "@/lib/decisions";
import { eventLabel, isReviewOverdue, relativeAge } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Project timeline (DESIGN §8): a list of DECISIONS ordered by activity, two lines each —
// identity on top, the pulse (last event) below. Filters live in the URL so a filtered
// view is pasteable in a chat.

// Kept low on purpose: the pulse query filters with .in(decision_id, …) and a long id
// list would blow past the PostgREST URL budget.
const DECISION_LIMIT = 100;

/** The pulse line only needs ordering + the event type; nothing else is fetched. */
interface PulseEvent {
  id: string;
  decision_id: string;
  seq: number;
  event_type: DecisionEventType;
  occurred_at: string;
  recorded_at: string;
}

interface TimelineSearchParams {
  status?: string | string[];
  type?: string | string[];
  q?: string | string[];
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

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function buildHref(base: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `${base}?${query}` : base;
}

function FilterRow({
  label,
  base,
  active,
  options,
  paramName,
  current,
}: {
  label: string;
  base: string;
  active: string | undefined;
  options: readonly string[];
  paramName: "status" | "type";
  current: Record<string, string | undefined>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[11px] font-medium uppercase tracking-wide text-neutral-500">
        {label}
      </span>
      {[undefined, ...options].map((option) => {
        const selected = active === option || (!active && option === undefined);
        return (
          <Link
            key={option ?? "all"}
            href={buildHref(base, { ...current, [paramName]: option })}
            prefetch={false}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              selected
                ? "border-neutral-300 bg-neutral-100 text-neutral-950"
                : "border-neutral-700 text-neutral-400 hover:border-neutral-500 hover:text-neutral-100"
            }`}
          >
            {option ?? "all"}
          </Link>
        );
      })}
    </div>
  );
}

export default async function ProjectTimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ ws: string; project: string }>;
  searchParams: Promise<TimelineSearchParams>;
}) {
  const [{ ws, project: projectSlug }, rawSearch] = await Promise.all([params, searchParams]);
  const db = await createClient();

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
  const pulse = new Map<string, { count: number; last: PulseEvent | undefined }>();
  if (decisions.length > 0) {
    const { data: eventData } = await db
      .from("decision_event")
      .select("id, decision_id, seq, event_type, occurred_at, recorded_at")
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
      pulse.set(decisionId, { count: events.length, last: latestEvent(events) });
    }
  }

  return (
    // pb-24 keeps the last row clear of the floating quick-add button.
    <div className="mx-auto max-w-4xl px-8 pt-8 pb-24">
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{project.name}</h1>
          <p className="mt-0.5 text-xs text-neutral-500">
            {plural(totals.count ?? 0, "decision")} · {plural(drafts.count ?? 0, "draft")}
            {filtered ? ` · ${decisions.length} matching` : null}
          </p>
        </div>
        <QuickAddTrigger />
      </header>

      <section className="mb-5 space-y-2 rounded-lg border border-neutral-800 p-3">
        <FilterRow
          label="Status"
          base={base}
          active={status}
          options={DECISION_STATUSES}
          paramName="status"
          current={current}
        />
        <FilterRow
          label="Type"
          base={base}
          active={type}
          options={DECISION_TYPES}
          paramName="type"
          current={current}
        />
        <form action={base} className="flex items-center gap-2 pt-1">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          {type ? <input type="hidden" name="type" value={type} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Search titles…"
            className={inputClass}
          />
          <button
            type="submit"
            className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 hover:border-neutral-400"
          >
            Search
          </button>
          {filtered ? (
            <Link
              href={base}
              prefetch={false}
              className="whitespace-nowrap text-xs text-neutral-500 hover:text-neutral-200"
            >
              Clear
            </Link>
          ) : null}
        </form>
      </section>

      {error ? (
        <p className="rounded-md border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">
          {error.message}
        </p>
      ) : null}

      {decisions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-neutral-800 p-10 text-center">
          <p className="text-sm text-neutral-400">
            {filtered
              ? "No decisions match these filters."
              : "No decisions logged in this project yet."}
          </p>
          <div className="mt-4 flex justify-center">
            {filtered ? (
              <Link
                href={base}
                prefetch={false}
                className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 hover:border-neutral-400"
              >
                Clear filters
              </Link>
            ) : (
              <QuickAddTrigger>+ Log the first decision</QuickAddTrigger>
            )}
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
          {decisions.map((decision) => {
            const activity = pulse.get(decision.id);
            const last = activity?.last;
            return (
              <li key={decision.id}>
                <Link
                  href={decisionPath(ws, decision.number)}
                  prefetch={false}
                  className="block px-4 py-3 hover:bg-neutral-900"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs tabular-nums text-neutral-400">
                      {formatDecisionRef(decision.number)}
                    </span>
                    <TypeBadge type={decision.decision_type} />
                    <StatusBadge status={decision.status} />
                    {isReviewOverdue(decision.status, decision.review_by) && decision.review_by ? (
                      <ReviewOverdueBadge reviewBy={decision.review_by} />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate text-sm text-neutral-100">
                      {decision.title}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 text-xs text-neutral-500">
                    <span className="truncate">
                      {last
                        ? `last: ${eventLabel(last.event_type)} · ${relativeAge(last.occurred_at)}`
                        : `created ${relativeAge(decision.created_at)}`}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {activity?.count ?? 0} {activity?.count === 1 ? "event" : "events"}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
