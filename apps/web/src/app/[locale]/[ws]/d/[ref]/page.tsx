import {
  decisionPath,
  formatDecisionRef,
  isReviewOverdue,
  isTerminal,
  parseDecisionRef,
} from "@dex/core";
import { notFound } from "next/navigation";
import { discardDraft, promoteDraft } from "@/actions/triage";
import { ReviewOverdueBadge, StatusBadge } from "@/components/badges";
import { CopyLink } from "@/components/copy-link";
import { EventComposer } from "@/components/event-composer";
import { HeaderEditor } from "@/components/header-editor";
import { Link } from "@/components/link";
import { EvidenceInput, RelationInput } from "@/components/rail-forms";
import { SharePanel } from "@/components/share-panel";
import { SupersedePanel } from "@/components/supersede-panel";
import {
  buttonClass,
  Docket,
  primaryButtonClass,
  Rule,
  SectionLabel,
  Stamp,
  TypeLabel,
} from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { appUrl } from "@/lib/app-url";
import {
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
  revalidatedAt,
  sortEventsForThread,
} from "@/lib/decisions";
import {
  actorLabel,
  captureChannelLabel,
  EVIDENCE_ICON,
  eventLabel,
  evidenceKindLabel,
  type Fmt,
  isBackdated,
  isTransition,
  marginDate,
  participantRoleLabel,
  relationLabel,
  relativeAge,
  shortDate,
  statusLabel,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

// Decision detail (DESIGN §8), three layers: (A) the stable header — what was decided,
// (B) the context rail — evidence, relations, people, (C) the append-only thread with
// its composer. The page is meant to be read, and to be pasted into a chat as the basis
// of an argument, so the record itself is set as prose and the chrome stays marginal.
// Whoever lands here from an old link must reach the current truth in one click, hence
// the stamp and the banner on terminal decisions.

function EvidenceLabel({ evidence, fmt }: { evidence: EvidenceRow; fmt: Fmt }) {
  const label =
    evidence.title ??
    evidence.external_ref ??
    evidence.url ??
    evidence.excerpt ??
    fmt.dict.record.evidence.untitled;
  const text = label.length > 120 ? `${label.slice(0, 117)}…` : label;
  return (
    <span className="min-w-0">
      <span className="mr-1 text-ink-faint" aria-hidden="true">
        {EVIDENCE_ICON[evidence.kind]}
      </span>
      <span className="margin-note mr-1.5">{evidenceKindLabel(evidence.kind, fmt)}</span>
      {evidence.url ? (
        <a
          href={evidence.url}
          target="_blank"
          rel="noreferrer"
          className="break-all text-ink underline decoration-paper-line underline-offset-2 transition-colors hover:decoration-stamp"
        >
          {text}
        </a>
      ) : (
        <span className="break-words text-ink">{text}</span>
      )}
    </span>
  );
}

/** A field of the record: label in the margin, value on the line. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="margin-note">{label}</dt>
      <dd className="mt-0.5 text-ink-soft text-sm">{children}</dd>
    </div>
  );
}

export default async function DecisionDetailPage({
  params,
}: {
  params: Promise<{ locale: string; ws: string; ref: string }>;
}) {
  const { locale, ws, ref } = await params;
  if (!isLocale(locale)) notFound();
  const decisionNumber = parseDecisionRef(ref);
  if (decisionNumber === null) notFound();

  const [dict, db] = await Promise.all([getDictionary(locale), createClient()]);
  // The pair every formatter takes: the locale writes the dates, the dictionary the words.
  const fmt: Fmt = { locale, dict };
  const t = dict.record;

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
  const permalink = `${appUrl()}${path}`;
  const overdue = isReviewOverdue(decision.status, decision.review_by, revalidatedAt(events));
  const terminal = isTerminal(decision.status);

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
    <div className="mx-auto max-w-5xl px-5 pt-8 pb-24 sm:px-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <Link
          href={project ? `/${ws}/${project.slug}` : `/${ws}`}
          prefetch={false}
          className="margin-note transition-colors hover:text-stamp"
        >
          ← {project?.name ?? t.timeline}
        </Link>
        <CopyLink url={permalink} />
      </div>

      {/* (A) Stable header — the record itself, set to be read and quoted. */}
      <header className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Docket>{formatDecisionRef(decision.number)}</Docket>
            <TypeLabel type={decision.decision_type} />
            {/* On a closed record the stamp says the status; the mark is kept for the
                narrow layout, where the stamp does not fit beside the title. */}
            <span className={terminal ? "sm:hidden" : undefined}>
              <StatusBadge status={decision.status} />
            </span>
            {overdue && decision.review_by ? (
              <ReviewOverdueBadge reviewBy={decision.review_by} />
            ) : null}
          </div>

          <h1 className="mt-2 max-w-[30ch] font-display text-[1.75rem] leading-[1.2] tracking-tight sm:max-w-[34ch] sm:text-[2rem]">
            {decision.title}
          </h1>
        </div>

        {terminal ? (
          <div className="hidden shrink-0 translate-x-1 translate-y-7 sm:block">
            <Stamp>{statusLabel(decision.status, fmt)}</Stamp>
          </div>
        ) : null}
      </header>

      {/* The triage gesture, where the draft is actually being read. It lived only in the
          queue, so deciding on one meant going back, landing in the project, and finding
          the queue again — three navigations to answer a question already on screen. */}
      {decision.status === "draft" ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-ink-draft border-l-2 bg-paper-edge py-3 pr-3 pl-3">
          <p className="min-w-0 flex-1 text-ink-soft text-sm">{t.draftGate.hint}</p>
          <div className="flex shrink-0 items-center gap-3">
            <form action={promoteDraft}>
              <input type="hidden" name="decisionId" value={decision.id} />
              {/* Where to come back to: the record refreshes in place, no trip to the queue. */}
              <input type="hidden" name="path" value={`/${locale}/${ws}/d/${ref}`} />
              <button type="submit" className={primaryButtonClass}>
                {dict.health.triage.promote}
              </button>
            </form>
            <form action={discardDraft}>
              <input type="hidden" name="decisionId" value={decision.id} />
              {/* Where to come back to: the record refreshes in place, no trip to the queue. */}
              <input type="hidden" name="path" value={`/${locale}/${ws}/d/${ref}`} />
              <button type="submit" className={buttonClass}>
                {dict.health.triage.discard}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {terminal ? (
        <p className="mt-4 border-ink-closed border-l-2 py-1 pl-3 text-ink-soft text-sm">
          {current?.kind === "current" ? (
            <>
              {current.via?.how === "merged" ? t.lineage.mergedInto : t.lineage.supersededBy}{" "}
              {current.hops > 1 && current.via ? (
                <>
                  <Link
                    href={decisionPath(ws, current.via.number)}
                    prefetch={false}
                    className="font-mono text-ink underline decoration-paper-line underline-offset-2 hover:decoration-stamp"
                  >
                    {formatDecisionRef(current.via.number)}
                  </Link>
                  {t.lineage.thenCurrent}{" "}
                </>
              ) : null}
              <Link
                href={decisionPath(ws, current.number)}
                prefetch={false}
                className="font-mono text-ink underline decoration-paper-line underline-offset-2 hover:decoration-stamp"
              >
                {formatDecisionRef(current.number)}
              </Link>{" "}
              — {current.title}.{" "}
              <Link
                href={decisionPath(ws, current.number)}
                prefetch={false}
                className="whitespace-nowrap text-stamp underline decoration-stamp/40 underline-offset-2"
              >
                {t.lineage.viewCurrent}
              </Link>
            </>
          ) : current?.kind === "dead_end" ? (
            <>
              {t.lineage.deadEndLead}{" "}
              <Link
                href={decisionPath(ws, current.number)}
                prefetch={false}
                className="font-mono text-ink underline decoration-paper-line underline-offset-2 hover:decoration-stamp"
              >
                {formatDecisionRef(current.number)}
              </Link>
              {t.lineage.deadEndTail(statusLabel(current.status, fmt).toLocaleLowerCase(locale))}
            </>
          ) : (
            t.lineage.noSuccessor(statusLabel(decision.status, fmt).toLocaleLowerCase(locale))
          )}
        </p>
      ) : null}

      {decision.statement ? (
        <p className="prose-record mt-6 whitespace-pre-wrap">{decision.statement}</p>
      ) : (
        <p className="mt-6 text-ink-faint text-sm italic">{t.statementMissing}</p>
      )}

      {decision.context ? (
        <section className="mt-7">
          <SectionLabel>{t.contextHeading}</SectionLabel>
          <p className="prose-record whitespace-pre-wrap text-[1rem] text-ink-soft">
            {decision.context}
          </p>
        </section>
      ) : null}

      <Rule className="mt-8" />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 py-4 sm:grid-cols-3 lg:grid-cols-5">
        <Field label={t.fields.workUnit}>
          {decision.work_unit_ref ? (
            <span className="font-mono">
              {decision.work_unit_ref}
              {decision.work_unit_verified_by ? null : (
                <span className="font-sans text-ink-faint"> · {t.fields.unverified}</span>
              )}
            </span>
          ) : (
            t.fields.empty
          )}
        </Field>
        <Field label={t.fields.decided}>{shortDate(decision.decided_at, fmt)}</Field>
        <Field label={t.fields.reviewBy}>{shortDate(decision.review_by, fmt)}</Field>
        <Field label={t.fields.capturedVia}>
          {captureChannelLabel(decision.captured_via, fmt)}
        </Field>
        <Field label={t.fields.tags}>
          {decision.tags.length > 0 ? decision.tags.join(" · ") : t.fields.empty}
        </Field>
      </dl>
      <Rule />

      <HeaderEditor
        decisionId={decision.id}
        title={decision.title}
        statement={decision.statement}
        context={decision.context}
        tags={decision.tags}
        decisionType={decision.decision_type}
        reviewBy={decision.review_by}
        workUnit={decision.work_unit_ref}
      />

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {/* (C) Append-only thread */}
        <section aria-label={t.thread.aria}>
          <SectionLabel>{t.thread.heading(events.length)}</SectionLabel>

          {events.length === 0 ? (
            <p className="border-paper-line border-y border-dashed py-8 text-center text-ink-faint text-sm">
              {t.thread.empty}
            </p>
          ) : (
            <ol className="border-paper-line border-b">
              {events.map((event) => {
                const isRetracted = retracted.has(event.id);
                const backdated = isBackdated(event.occurred_at, event.recorded_at);
                return (
                  <li key={event.id} className="ledger-row">
                    <div className="min-w-0">
                      <div className="margin-note tabular-nums">
                        {marginDate(event.occurred_at, fmt)}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[0.625rem] text-ink-faint">
                        {actorLabel(event, profiles, fmt)}
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                        <span
                          className={`margin-note ${
                            isRetracted
                              ? "text-ink-faint"
                              : isTransition(event.event_type)
                                ? "text-ink"
                                : "text-ink-soft"
                          }`}
                        >
                          {eventLabel(event.event_type, fmt)}
                        </span>
                        {/* Bibliographic aside, set apart from the small-caps event type so
                            the two do not read as one string. */}
                        {backdated ? (
                          <span className="font-display text-ink-faint text-xs italic">
                            {t.thread.recordedOn(shortDate(event.recorded_at, fmt))}
                          </span>
                        ) : null}
                        {isRetracted ? (
                          <span className="font-display text-ink-challenged text-xs italic">
                            {t.thread.retracted}
                          </span>
                        ) : null}
                      </div>

                      {event.body ? (
                        <p
                          className={`mt-1 max-w-[62ch] whitespace-pre-wrap font-display text-[0.9375rem] leading-relaxed ${
                            isRetracted ? "errata" : "text-ink"
                          }`}
                        >
                          {event.body}
                        </p>
                      ) : null}

                      {(pinned.get(event.id) ?? []).length > 0 ? (
                        <ul className="mt-2 space-y-1 border-paper-line border-l pl-3 text-xs">
                          {(pinned.get(event.id) ?? []).map((item) => (
                            <li key={item.id}>
                              <EvidenceLabel evidence={item} fmt={fmt} />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="mt-6 space-y-3">
            <EventComposer decisionId={decision.id} status={decision.status} />
            <SupersedePanel decisionId={decision.id} />
          </div>
        </section>

        {/* (B) Context rail — file notes, not cards. */}
        <aside className="space-y-7">
          <section>
            <SectionLabel>{t.evidence.heading(evidence.length)}</SectionLabel>
            <Rule className="mb-2" />
            {evidence.length === 0 ? (
              <p className="text-ink-faint text-xs italic">{t.evidence.empty}</p>
            ) : (
              <ul className="space-y-1.5 text-xs leading-relaxed">
                {evidence.map((item) => (
                  <li key={item.id}>
                    <EvidenceLabel evidence={item} fmt={fmt} />
                  </li>
                ))}
              </ul>
            )}
            <EvidenceInput decisionId={decision.id} />
          </section>

          <section>
            <SectionLabel>{t.relations.heading(relations.length)}</SectionLabel>
            <Rule className="mb-2" />
            {relations.length === 0 ? (
              <p className="text-ink-faint text-xs italic">{t.relations.empty}</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {relations.map(({ relation, direction, other }) => (
                  <li key={`${relation.id}-${direction}`}>
                    <span className="margin-note mr-1.5">
                      {relationLabel(relation.relation_type, direction, fmt)}
                    </span>
                    {other ? (
                      <>
                        <Link
                          href={decisionPath(ws, other.number)}
                          prefetch={false}
                          className="font-mono text-ink underline decoration-paper-line underline-offset-2 hover:decoration-stamp"
                        >
                          {formatDecisionRef(other.number)}
                        </Link>
                        <span className="mt-0.5 block font-display text-ink-soft text-[0.8125rem] leading-snug">
                          {other.title}
                        </span>
                      </>
                    ) : (
                      <span className="text-ink-faint">{t.relations.hidden}</span>
                    )}
                    {relation.note ? (
                      <span className="mt-0.5 block text-ink-faint">{relation.note}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <RelationInput decisionId={decision.id} />
          </section>

          <section>
            <SectionLabel>{t.participants.heading(participants.length)}</SectionLabel>
            <Rule className="mb-2" />
            {participants.length === 0 ? (
              <p className="text-ink-faint text-xs italic">{t.participants.empty}</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {participants.map((participant) => (
                  <li key={participant.id} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-ink">
                      {(participant.user_id ? profiles.get(participant.user_id) : null) ??
                        participant.display_name ??
                        t.participants.external}
                    </span>
                    <span className="margin-note shrink-0">
                      {participantRoleLabel(participant.role, fmt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <SharePanel decisionId={decision.id} />

          <p className="margin-note">{t.lastActivity(relativeAge(decision.updated_at, fmt))}</p>
        </aside>
      </div>
    </div>
  );
}
