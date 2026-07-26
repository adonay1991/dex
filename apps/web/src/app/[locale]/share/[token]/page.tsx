import type { DecisionEventType, DecisionStatus, DecisionType, EvidenceKind } from "@dex/core";
import { formatDecisionRef, resolveRetractedIds } from "@dex/core";
import { notFound } from "next/navigation";
import { Docket, SectionLabel, Stamp, StatusMark, TypeLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { sha256Hex } from "@/lib/hash";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Public, read-only view of ONE decision thread. No session, no workspace access:
// the token is resolved server-side and only this decision is ever returned. The reader
// has the least context of anyone, so the page reads as a document — provenance at the
// top, the record in prose, the thread underneath — and never as an app.
//
// The language comes from the URL, and there is no switch here: whoever issued the link
// chose it (actions/share.ts), because this reader has no session to remember a choice in.

const TERMINAL: DecisionStatus[] = ["superseded", "reverted", "merged"];

function fmt(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export default async function SharedDecisionPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const dict = await getDictionary(locale);
  const copy = dict.settings.sharedRecord;
  const db = createAdminClient();

  const { data: link } = await db
    .from("share_link")
    .select("decision_id, expires_at, revoked_at")
    .eq("token_hash", sha256Hex(token))
    .maybeSingle();

  if (!link || link.revoked_at || Date.parse(link.expires_at) < Date.now()) notFound();

  const [{ data: decision }, { data: events }, { data: evidence }] = await Promise.all([
    db
      .from("decision")
      .select("number, title, statement, context, status, decision_type, decided_at, review_by")
      .eq("id", link.decision_id)
      .maybeSingle(),
    db
      .from("decision_event")
      .select("id, seq, event_type, body, occurred_at, recorded_at, actor_kind, retracts_event_id")
      .eq("decision_id", link.decision_id)
      .order("occurred_at")
      .order("seq"),
    db
      .from("evidence")
      .select("kind, provider, external_ref, url, title, excerpt, occurred_at")
      .eq("decision_id", link.decision_id),
  ]);

  if (!decision) notFound();

  const status = decision.status as DecisionStatus;
  const retracted = resolveRetractedIds(
    (events ?? []).map((e) => ({
      id: e.id,
      eventType: e.event_type,
      occurredAt: e.occurred_at,
      recordedAt: e.recorded_at,
      seq: e.seq,
      retractsEventId: e.retracts_event_id,
    })),
  );

  return (
    <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-paper-line pb-3">
        <span className="margin-note text-ink-soft">{copy.banner}</span>
        <span className="margin-note text-ink-soft">
          {copy.accessExpires(fmt(link.expires_at))}
        </span>
      </div>

      <header className="mt-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Docket>{formatDecisionRef(decision.number)}</Docket>
            <TypeLabel type={decision.decision_type as DecisionType} />
            <StatusMark status={status} />
            {decision.decided_at ? (
              <span className="margin-note text-ink-soft">
                {copy.decided(fmt(decision.decided_at))}
              </span>
            ) : null}
            {decision.review_by ? (
              <span className="margin-note text-ink-soft">{copy.reviewBy(decision.review_by)}</span>
            ) : null}
          </div>
          {/* The overprint is reserved for records that are closed. */}
          {TERMINAL.includes(status) ? <Stamp>{dict.status[status]}</Stamp> : null}
        </div>

        <h1 className="mt-4 font-display text-3xl leading-tight tracking-tight">
          {decision.title}
        </h1>
        {decision.statement ? (
          <p className="prose-record mt-5 whitespace-pre-wrap">{decision.statement}</p>
        ) : null}
      </header>

      {decision.context ? (
        <section className="mt-8">
          <SectionLabel>{copy.why}</SectionLabel>
          <p className="prose-record whitespace-pre-wrap text-ink-soft">{decision.context}</p>
        </section>
      ) : null}

      {evidence?.length ? (
        <section className="mt-8">
          <SectionLabel>{copy.evidence}</SectionLabel>
          <ul>
            {evidence.map((e, i) => (
              <li key={`${e.kind}-${e.external_ref ?? i}`} className="ledger-row">
                <span className="margin-note text-ink-soft">
                  {copy.evidenceKinds[e.kind as EvidenceKind]}
                </span>
                <div className="min-w-0">
                  {e.url ? (
                    <a
                      href={e.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-stamp underline-offset-4 hover:underline"
                    >
                      {e.external_ref ?? e.title ?? e.url}
                    </a>
                  ) : (
                    // A chat excerpt often has no ref and no title; the quote is the evidence.
                    <span className="text-sm">{e.external_ref ?? e.title}</span>
                  )}
                  {e.excerpt ? (
                    <blockquote className="mt-1.5 border-l-2 border-paper-line pl-3 font-display text-sm italic text-ink-soft">
                      {e.excerpt}
                    </blockquote>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-8">
        <SectionLabel>{copy.whatHappenedNext}</SectionLabel>
        <ol>
          {(events ?? []).map((ev) => {
            // An external reader has the least context: a retracted entry must never
            // read as current.
            const isRetracted = retracted.has(ev.id);
            const backdated =
              Date.parse(ev.recorded_at) - Date.parse(ev.occurred_at) > 7 * 86_400_000;
            return (
              <li key={ev.id} className="ledger-row">
                <span className="margin-note text-ink-soft">{fmt(ev.occurred_at)}</span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2">
                    <span className="margin-note text-ink">
                      {copy.eventTypes[ev.event_type as DecisionEventType]}
                    </span>
                    {/* Backfilled long after the fact — DESIGN §4.1. */}
                    {backdated ? (
                      <span className="margin-note text-ink-soft">
                        {copy.recorded(fmt(ev.recorded_at))}
                      </span>
                    ) : null}
                    {ev.actor_kind === "system" ? (
                      <span className="margin-note text-ink-soft">{copy.bySystem}</span>
                    ) : null}
                    {isRetracted ? (
                      <span className="margin-note text-ink-challenged">{copy.retracted}</span>
                    ) : null}
                  </p>
                  {ev.body ? (
                    <p
                      className={`mt-1 whitespace-pre-wrap font-display text-[1.0625rem] leading-relaxed ${
                        isRetracted ? "errata" : ""
                      }`}
                    >
                      {ev.body}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <footer className="mt-12 border-t border-paper-line pt-4">
        <p className="margin-note text-ink-soft">{copy.footer}</p>
      </footer>
    </main>
  );
}
