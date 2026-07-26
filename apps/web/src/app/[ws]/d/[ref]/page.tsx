import { decisionPath, formatDecisionRef, isTerminal, parseDecisionRef } from "@dex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewOverdueBadge, StatusBadge, TypeBadge } from "@/components/badges";
import { CopyLink } from "@/components/copy-link";
import { EventComposer } from "@/components/event-composer";
import { HeaderEditor } from "@/components/header-editor";
import { EvidenceInput, RelationInput } from "@/components/rail-forms";
import { SharePanel } from "@/components/share-panel";
import { SupersedePanel } from "@/components/supersede-panel";
import {
  actorName,
  DECISION_COLUMNS,
  type DecisionRow,
  EVENT_COLUMNS,
  EVIDENCE_COLUMNS,
  type EventRow,
  type EvidenceRow,
  getDecisionByNumber,
  getProfileNames,
  getWorkspaceBySlug,
  PARTICIPANT_COLUMNS,
  type ParticipantRow,
  RELATION_COLUMNS,
  type RelationRow,
  resolveCurrentDecision,
  retractedEventIds,
  sortEventsForThread,
} from "@/lib/decisions";
import {
  EVIDENCE_ICON,
  eventLabel,
  isBackdated,
  isReviewOverdue,
  relationLabel,
  relativeAge,
  shortDate,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Decision detail (DESIGN §8), three layers: (A) the stable header — what was decided,
// (B) the context rail — evidence, relations, people, (C) the append-only thread with
// its composer. Whoever lands here from an old link must reach the current truth in one
// click, hence the banner on terminal decisions.

function EvidenceLabel({ evidence }: { evidence: EvidenceRow }) {
  const label =
    evidence.title ?? evidence.external_ref ?? evidence.url ?? evidence.excerpt ?? "evidence";
  const text = label.length > 120 ? `${label.slice(0, 117)}…` : label;
  return (
    <span className="min-w-0">
      <span className="mr-1 text-neutral-500" aria-hidden="true">
        {EVIDENCE_ICON[evidence.kind]}
      </span>
      <span className="mr-1.5 font-mono text-[10px] uppercase text-neutral-500">
        {evidence.kind.replace(/_/g, " ")}
      </span>
      {evidence.url ? (
        <a
          href={evidence.url}
          target="_blank"
          rel="noreferrer"
          className="break-all text-neutral-200 underline decoration-neutral-700 hover:decoration-neutral-300"
        >
          {text}
        </a>
      ) : (
        <span className="break-words text-neutral-200">{text}</span>
      )}
    </span>
  );
}

export default async function DecisionDetailPage({
  params,
}: {
  params: Promise<{ ws: string; ref: string }>;
}) {
  const { ws, ref } = await params;
  const decisionNumber = parseDecisionRef(ref);
  if (decisionNumber === null) notFound();

  const db = await createClient();
  const workspace = await getWorkspaceBySlug(db, ws);
  if (!workspace) notFound();

  const decision = await getDecisionByNumber(db, workspace.id, decisionNumber);
  if (!decision) notFound();

  const [
    { data: eventData },
    { data: evidenceData },
    { data: outgoingData },
    { data: incomingData },
    { data: participantData },
    { data: projectData },
  ] = await Promise.all([
    db.from("decision_event").select(EVENT_COLUMNS).eq("decision_id", decision.id).limit(500),
    db.from("evidence").select(EVIDENCE_COLUMNS).eq("decision_id", decision.id).limit(200),
    db.from("decision_relation").select(RELATION_COLUMNS).eq("from_decision_id", decision.id),
    db.from("decision_relation").select(RELATION_COLUMNS).eq("to_decision_id", decision.id),
    db.from("decision_participant").select(PARTICIPANT_COLUMNS).eq("decision_id", decision.id),
    db.from("project").select("slug, name").eq("id", decision.project_id).maybeSingle(),
  ]);

  const events = sortEventsForThread((eventData ?? []) as EventRow[]);
  const evidence = (evidenceData ?? []) as EvidenceRow[];
  const outgoing = (outgoingData ?? []) as RelationRow[];
  const incoming = (incomingData ?? []) as RelationRow[];
  const participants = (participantData ?? []) as ParticipantRow[];
  const project = projectData as { slug: string; name: string } | null;

  const relatedIds = [
    ...outgoing.map((relation) => relation.to_decision_id),
    ...incoming.map((relation) => relation.from_decision_id),
  ];
  const [{ data: relatedData }, profiles, current] = await Promise.all([
    relatedIds.length > 0
      ? db
          .from("decision")
          .select(DECISION_COLUMNS)
          .in("id", [...new Set(relatedIds)])
      : Promise.resolve({ data: [] }),
    getProfileNames(db, [
      ...events.flatMap((event) => (event.actor_user_id ? [event.actor_user_id] : [])),
      ...participants.flatMap((participant) => (participant.user_id ? [participant.user_id] : [])),
    ]),
    isTerminal(decision.status) ? resolveCurrentDecision(db, decision) : Promise.resolve(null),
  ]);
  const related = new Map(
    ((relatedData ?? []) as DecisionRow[]).map((row) => [row.id, row] as const),
  );

  const retracted = retractedEventIds(events);
  const pinned = new Map<string, EvidenceRow[]>();
  for (const item of evidence) {
    if (!item.event_id) continue;
    const list = pinned.get(item.event_id) ?? [];
    list.push(item);
    pinned.set(item.event_id, list);
  }

  const path = decisionPath(ws, decision.number);
  const permalink = `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}${path}`;
  const overdue = isReviewOverdue(decision.status, decision.review_by);

  const relations = [
    ...outgoing.map((relation) => ({
      relation,
      direction: "outgoing" as const,
      other: related.get(relation.to_decision_id),
    })),
    ...incoming.map((relation) => ({
      relation,
      direction: "incoming" as const,
      other: related.get(relation.from_decision_id),
    })),
  ];

  return (
    // pb-24 keeps the rail clear of the floating quick-add button.
    <div className="mx-auto max-w-5xl px-8 pt-8 pb-24">
      <div className="mb-4 flex items-center justify-between gap-3">
        <Link
          href={project ? `/${ws}/${project.slug}` : `/${ws}`}
          prefetch={false}
          className="text-xs text-neutral-500 hover:text-neutral-200"
        >
          ← {project?.name ?? "Timeline"}
        </Link>
        <CopyLink url={permalink} />
      </div>

      {/* (A) Stable header */}
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm tabular-nums text-neutral-400">
            {formatDecisionRef(decision.number)}
          </span>
          <TypeBadge type={decision.decision_type} />
          <StatusBadge status={decision.status} />
          {overdue && decision.review_by ? (
            <ReviewOverdueBadge reviewBy={decision.review_by} />
          ) : null}
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{decision.title}</h1>

        {isTerminal(decision.status) ? (
          <p className="mt-3 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-300">
            {current?.kind === "current" ? (
              <>
                {decision.status === "merged" ? "Merged into" : "Superseded by"}{" "}
                <Link
                  href={decisionPath(ws, current.number)}
                  prefetch={false}
                  className="font-mono underline"
                >
                  {formatDecisionRef(current.number)}
                </Link>{" "}
                — {current.title}{" "}
                <Link
                  href={decisionPath(ws, current.number)}
                  prefetch={false}
                  className="whitespace-nowrap underline"
                >
                  view current →
                </Link>
              </>
            ) : current?.kind === "dead_end" ? (
              <>
                The chain ends at{" "}
                <Link
                  href={decisionPath(ws, current.number)}
                  prefetch={false}
                  className="font-mono underline"
                >
                  {formatDecisionRef(current.number)}
                </Link>
                , which is {current.status} — there is no current decision.
              </>
            ) : (
              <>This decision is {decision.status}; nothing replaces it.</>
            )}
          </p>
        ) : null}

        {decision.statement ? (
          <section className="mt-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              What was decided
            </h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-200">
              {decision.statement}
            </p>
          </section>
        ) : null}

        {decision.context ? (
          <section className="mt-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Why (context at the time)
            </h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-300">{decision.context}</p>
          </section>
        ) : null}

        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs text-neutral-500">
          <div>
            <dt className="inline font-medium">Decided </dt>
            <dd className="inline text-neutral-300">{shortDate(decision.decided_at)}</dd>
          </div>
          <div>
            <dt className="inline font-medium">Review by </dt>
            <dd className="inline text-neutral-300">{shortDate(decision.review_by)}</dd>
          </div>
          <div>
            <dt className="inline font-medium">Captured via </dt>
            <dd className="inline text-neutral-300">{decision.captured_via}</dd>
          </div>
          {decision.tags.length > 0 ? (
            <div>
              <dt className="inline font-medium">Tags </dt>
              <dd className="inline text-neutral-300">{decision.tags.join(" · ")}</dd>
            </div>
          ) : null}
        </dl>

        <HeaderEditor
          decisionId={decision.id}
          title={decision.title}
          statement={decision.statement}
          context={decision.context}
          tags={decision.tags}
          decisionType={decision.decision_type}
          reviewBy={decision.review_by}
        />
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* (C) Append-only thread */}
        <section aria-label="Decision thread" className="order-2 lg:order-1">
          <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Thread ({events.length} {events.length === 1 ? "event" : "events"}, oldest first)
          </h2>

          {events.length === 0 ? (
            <p className="rounded-lg border border-dashed border-neutral-800 p-6 text-center text-sm text-neutral-500">
              No events yet.
            </p>
          ) : (
            <ol className="space-y-4 border-l border-neutral-800 pl-4">
              {events.map((event) => {
                const isRetracted = retracted.has(event.id);
                return (
                  <li key={event.id} className={isRetracted ? "opacity-60" : undefined}>
                    <div className="flex flex-wrap items-baseline gap-2 text-xs">
                      <span className="font-mono font-semibold uppercase text-neutral-200">
                        {eventLabel(event.event_type)}
                      </span>
                      <span className="text-neutral-500">{shortDate(event.occurred_at)}</span>
                      <span className="text-neutral-600">·</span>
                      <span className="text-neutral-400">{actorName(event, profiles)}</span>
                      {isBackdated(event.occurred_at, event.recorded_at) ? (
                        <span className="rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-500">
                          recorded {shortDate(event.recorded_at)}
                        </span>
                      ) : null}
                      {isRetracted ? (
                        <span className="rounded border border-neutral-700 px-1.5 py-0.5 text-[10px] text-neutral-500">
                          retracted
                        </span>
                      ) : null}
                    </div>
                    {event.body ? (
                      <p
                        className={`mt-1 whitespace-pre-wrap text-sm text-neutral-300 ${
                          isRetracted ? "line-through" : ""
                        }`}
                      >
                        {event.body}
                      </p>
                    ) : null}
                    {(pinned.get(event.id) ?? []).map((item) => (
                      <p key={item.id} className="mt-1 text-xs">
                        <EvidenceLabel evidence={item} />
                      </p>
                    ))}
                  </li>
                );
              })}
            </ol>
          )}

          <div className="mt-5 space-y-3">
            <EventComposer decisionId={decision.id} status={decision.status} />
            <SupersedePanel decisionId={decision.id} />
          </div>
        </section>

        {/* (B) Context rail */}
        <aside className="order-1 space-y-6 lg:order-2">
          <section>
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Evidence ({evidence.length})
            </h2>
            {evidence.length === 0 ? (
              <p className="mt-1 text-xs text-neutral-600">
                No evidence yet — a decision without receipts is hearsay.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {evidence.map((item) => (
                  <li key={item.id}>
                    <EvidenceLabel evidence={item} />
                  </li>
                ))}
              </ul>
            )}
            <EvidenceInput decisionId={decision.id} />
          </section>

          <section>
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Relations ({relations.length})
            </h2>
            {relations.length === 0 ? (
              <p className="mt-1 text-xs text-neutral-600">No related decisions.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {relations.map(({ relation, direction, other }) => (
                  <li key={`${relation.id}-${direction}`}>
                    <span className="text-neutral-500">
                      {relationLabel(relation.relation_type, direction)}{" "}
                    </span>
                    {other ? (
                      <Link
                        href={decisionPath(ws, other.number)}
                        prefetch={false}
                        className="font-mono text-neutral-200 underline decoration-neutral-700"
                      >
                        {formatDecisionRef(other.number)}
                      </Link>
                    ) : (
                      <span className="text-neutral-500">(not visible)</span>
                    )}
                    {other ? <span className="block text-neutral-500">{other.title}</span> : null}
                    {relation.note ? (
                      <span className="block text-neutral-600">{relation.note}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <RelationInput decisionId={decision.id} />
          </section>

          <section>
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Participants ({participants.length})
            </h2>
            {participants.length === 0 ? (
              <p className="mt-1 text-xs text-neutral-600">Nobody recorded yet.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-xs">
                {participants.map((participant) => (
                  <li key={participant.id} className="text-neutral-300">
                    {(participant.user_id ? profiles.get(participant.user_id) : null) ??
                      participant.display_name ??
                      "external party"}
                    <span className="ml-1.5 text-neutral-600">{participant.role}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <SharePanel decisionId={decision.id} />

          <p className="text-[11px] text-neutral-600">
            Last activity {relativeAge(decision.updated_at)}
          </p>
        </aside>
      </div>
    </div>
  );
}
