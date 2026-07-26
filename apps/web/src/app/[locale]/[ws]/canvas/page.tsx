import {
  DECISION_TYPES,
  type DecisionEventType,
  type DecisionType,
  decisionPath,
  formatDecisionRef,
  parseDecisionRef,
} from "@dex/core";
import { notFound } from "next/navigation";
import { CanvasLegend } from "@/components/canvas/canvas-legend";
import { CanvasToolbar } from "@/components/canvas/canvas-toolbar";
import { type CanvasQuery, canvasHref, parseDepth } from "@/components/canvas/query";
import { RelationsCanvas } from "@/components/canvas/relations-canvas";
import { RelationsList } from "@/components/canvas/relations-list";
import type { RecordSummary } from "@/components/canvas/types";
import { Link } from "@/components/link";
import { buttonClass } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import {
  getWorkspaceBySlug,
  latestEvent,
  RELATION_COLUMNS,
  type RelationRow,
} from "@/lib/decisions";
import { eventLabel, type Fmt, relationLabel, relativeAge } from "@/lib/format";
import { buildCanvas, filterDecisions, type GraphDecision } from "@/lib/graph";
import { createClient } from "@/lib/supabase/server";

// The canvas (DESIGN §8, relations): every decision in the workspace laid out as a file
// card, every relation drawn as the annotation that connects them. It answers a question
// no list can — "what replaced what, and what is this decision standing on?".
//
// The layout is computed on the server (lib/graph.ts) and shipped positioned, so the same
// URL always opens the same picture and the client does no graph work.

/** The canvas stops being readable long before this; the cap is a safety rail. */
const DECISION_LIMIT = 300;
const RELATION_LIMIT = 2000;
/** Beyond this the pulse query's `.in(...)` would outgrow the PostgREST URL budget. */
const PULSE_LIMIT = 120;

interface CanvasSearchParams {
  project?: string | string[];
  type?: string | string[];
  live?: string | string[];
  unlinked?: string | string[];
  focus?: string | string[];
  depth?: string | string[];
}

interface PulseEvent {
  id: string;
  decision_id: string;
  seq: number;
  event_type: DecisionEventType;
  occurred_at: string;
  recorded_at: string;
}

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function flag(value: string | string[] | undefined): boolean {
  const raw = single(value);
  return raw === "1" || raw === "true";
}

function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-[2px] border border-paper-line border-dashed p-10 text-center">
      <p className="font-display text-[15px] text-ink">{title}</p>
      {children ? <div className="mt-3 text-sm text-ink-soft">{children}</div> : null}
    </div>
  );
}

export default async function CanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; ws: string }>;
  searchParams: Promise<CanvasSearchParams>;
}) {
  const [{ locale, ws }, rawSearch] = await Promise.all([params, searchParams]);
  if (!isLocale(locale)) notFound();
  // The same `{ locale, dict }` pair `useI18n()` hands a client component, built here from
  // the URL so the server renders the page in the language it was asked for.
  const fmt: Fmt = { locale, dict: await getDictionary(locale) };
  const t = fmt.dict.canvas;
  const db = await createClient();

  const workspace = await getWorkspaceBySlug(db, ws);
  if (!workspace) notFound();

  const [{ data: projectData }, { data: decisionData }, { data: relationData }] = await Promise.all(
    [
      db
        .from("project")
        .select("id, slug, name")
        .eq("workspace_id", workspace.id)
        .is("archived_at", null)
        .order("name"),
      db
        .from("decision")
        .select("id, number, title, status, decision_type, project_id, updated_at")
        .eq("workspace_id", workspace.id)
        // Newest first so the cap keeps the recent end of the archive, not the oldest —
        // re-sorted ascending below once the 300 are picked, since everything downstream
        // (the layout, the toolbar, a direct id lookup) expects reading order.
        .order("number", { ascending: false })
        .limit(DECISION_LIMIT),
      db
        .from("decision_relation")
        .select(RELATION_COLUMNS)
        .eq("workspace_id", workspace.id)
        .limit(RELATION_LIMIT),
    ],
  );

  const projects = (projectData ?? []) as { id: string; slug: string; name: string }[];
  const allDecisions = ((decisionData ?? []) as GraphDecision[]).sort(
    (a, b) => a.number - b.number,
  );
  const allRelations = (relationData ?? []) as RelationRow[];

  const base = `/${ws}/canvas`;
  const projectSlug = single(rawSearch.project);
  const project = projects.find((candidate) => candidate.slug === projectSlug) ?? null;
  const type = DECISION_TYPES.find((option) => option === single(rawSearch.type)) as
    | DecisionType
    | undefined;
  const live = flag(rawSearch.live);
  const unlinked = flag(rawSearch.unlinked);
  const depth = parseDepth(single(rawSearch.depth));

  const focusNumber = parseDecisionRef(single(rawSearch.focus) ?? "");
  const focusDecision =
    focusNumber === null
      ? null
      : (allDecisions.find((decision) => decision.number === focusNumber) ?? null);
  // Asked for by ref but not in the loaded set: either it doesn't exist, or it fell outside
  // the DECISION_LIMIT most recent decisions. Either way, drawing an unfiltered graph
  // without saying so reads as the request being silently dropped.
  const focusMissing =
    focusNumber !== null && !focusDecision ? formatDecisionRef(focusNumber) : null;

  const scoped = filterDecisions(allDecisions, {
    projectId: project?.id ?? null,
    type: type ?? null,
    liveOnly: live,
  });

  // A record asked for by name is never filtered out from under the reader: focusing a
  // superseded decision while "only what stands" is on must still show that decision.
  const decisions =
    focusDecision && !scoped.some((decision) => decision.id === focusDecision.id)
      ? [...scoped, focusDecision].sort((a, b) => a.number - b.number)
      : scoped;

  const graph = buildCanvas({
    decisions,
    relations: allRelations,
    focusId: focusDecision?.id ?? null,
    depth,
    includeUnlinked: unlinked,
  });

  const query: CanvasQuery = {
    project: project?.slug ?? null,
    type: type ?? null,
    live,
    unlinked,
    focus: focusDecision ? formatDecisionRef(focusDecision.number) : null,
    depth,
  };

  // The pulse line for the side panel: one query, last event per visible record.
  const visibleIds = graph.nodes.map((node) => node.id);
  const pulse = new Map<string, string>();
  if (visibleIds.length > 0 && visibleIds.length <= PULSE_LIMIT) {
    const { data: eventData } = await db
      .from("decision_event")
      .select("id, decision_id, seq, event_type, occurred_at, recorded_at")
      .in("decision_id", visibleIds)
      .order("occurred_at", { ascending: false })
      .limit(2000);
    const grouped = new Map<string, PulseEvent[]>();
    for (const event of (eventData ?? []) as PulseEvent[]) {
      const list = grouped.get(event.decision_id) ?? [];
      list.push(event);
      grouped.set(event.decision_id, list);
    }
    for (const [decisionId, events] of grouped) {
      const last = latestEvent(events);
      if (last)
        pulse.set(
          decisionId,
          `${eventLabel(last.event_type, fmt)} · ${relativeAge(last.occurred_at, fmt)}`,
        );
    }
  }

  const projectNames = new Map(projects.map((entry) => [entry.id, entry.name] as const));
  const decisionsById = new Map(decisions.map((decision) => [decision.id, decision] as const));

  const relationsByDecision = new Map<string, { text: string; href: string }[]>();
  const push = (id: string, entry: { text: string; href: string }) => {
    const list = relationsByDecision.get(id) ?? [];
    list.push(entry);
    relationsByDecision.set(id, list);
  };
  for (const edge of graph.edges) {
    push(edge.source, {
      text: `${relationLabel(edge.data.relationType, "outgoing", fmt)} ${formatDecisionRef(edge.data.toNumber)}`,
      href: decisionPath(ws, edge.data.toNumber),
    });
    push(edge.target, {
      text: `${relationLabel(edge.data.relationType, "incoming", fmt)} ${formatDecisionRef(edge.data.fromNumber)}`,
      href: decisionPath(ws, edge.data.fromNumber),
    });
  }

  const records: Record<string, RecordSummary> = {};
  for (const node of graph.nodes) {
    const decision = decisionsById.get(node.id);
    if (!decision) continue;
    const focused = node.data.focused;
    records[node.id] = {
      number: decision.number,
      title: decision.title,
      status: decision.status,
      decisionType: decision.decision_type,
      projectName: projectNames.get(decision.project_id) ?? null,
      lastEvent: pulse.get(node.id) ?? null,
      relations: relationsByDecision.get(node.id) ?? [],
      href: decisionPath(ws, decision.number),
      focusHref: canvasHref(base, {
        ...query,
        focus: focused ? null : formatDecisionRef(decision.number),
      }),
      focused,
    };
  }

  const filtered = Boolean(project || type || live || focusDecision);
  const firstProject = projects[0];
  // The canvas remount key: fresh selection and a fresh fit whenever the view changes.
  const canvasKey = canvasHref(base, query);

  return (
    <div className="mx-auto max-w-6xl px-6 pt-8 pb-24 sm:px-8">
      {/* Eyebrow above, title below — the same header shape as Health, Triage and
          Settings. The other way round, the serif descenders collided with the count. */}
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="margin-note">
            {[
              t.counts.records(graph.nodes.length),
              t.counts.relations(graph.edges.length),
              graph.hiddenUnlinked > 0 ? t.counts.hiddenUnlinked(graph.hiddenUnlinked) : null,
              allDecisions.length >= DECISION_LIMIT ? t.counts.decisionCap(DECISION_LIMIT) : null,
              allRelations.length >= RELATION_LIMIT ? t.counts.relationCap(RELATION_LIMIT) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">{t.title}</h1>
          <p className="mt-2 text-sm text-ink-soft">{t.intro}</p>
        </div>
        {firstProject ? (
          <Link href={`/${ws}/${firstProject.slug}`} prefetch={false} className={buttonClass}>
            ← {t.backToTimeline}
          </Link>
        ) : null}
      </header>

      <CanvasToolbar
        base={base}
        query={query}
        projects={projects.map((entry) => ({ slug: entry.slug, name: entry.name }))}
        focusRef={focusDecision ? formatDecisionRef(focusDecision.number) : null}
        focusMissing={focusMissing}
        fmt={fmt}
      />

      {allDecisions.length === 0 ? (
        <Empty title={t.empty.nothingLogged}>
          <p>{t.empty.nothingLoggedBody}</p>
        </Empty>
      ) : allRelations.length === 0 ? (
        <Empty title={t.empty.noRelations}>
          <p className="mx-auto max-w-md">{t.empty.noRelationsBody}</p>
          {firstProject ? (
            <p className="mt-4">
              <Link href={`/${ws}/${firstProject.slug}`} prefetch={false} className={buttonClass}>
                {t.openTimeline}
              </Link>
            </p>
          ) : null}
        </Empty>
      ) : graph.nodes.length === 0 ? (
        <Empty title={t.empty.noMatch}>
          <p>
            <Link href={base} prefetch={false} className={buttonClass}>
              {t.empty.clearFilters}
            </Link>
          </p>
        </Empty>
      ) : (
        <>
          <RelationsCanvas
            key={canvasKey}
            nodes={graph.nodes}
            edges={graph.edges}
            records={records}
          />
          {/* No annotations drawn, no key to read. */}
          {graph.edges.length > 0 ? <CanvasLegend fmt={fmt} /> : null}
          {graph.edges.length === 0 ? (
            <p className="mt-3 text-sm text-ink-soft">
              {filtered ? t.noRelationsInScope : t.noRelationsToDraw}
            </p>
          ) : null}
          <RelationsList ws={ws} edges={graph.edges} records={records} fmt={fmt} />
        </>
      )}
    </div>
  );
}
