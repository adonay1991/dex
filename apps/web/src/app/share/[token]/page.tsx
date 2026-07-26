import { formatDecisionRef, resolveRetractedIds } from "@dex/core";
import { notFound } from "next/navigation";
import { sha256Hex } from "@/lib/hash";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Public, read-only view of ONE decision thread. No session, no workspace access:
// the token is resolved server-side and only this decision is ever returned.

const TYPE_LABEL: Record<string, string> = {
  architecture: "ARCH",
  product: "PROD",
  agreement: "AGRM",
  workaround: "WKRD",
  process: "PROC",
  other: "OTHR",
};

function fmt(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export default async function SharedDecisionPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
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
    <main className="mx-auto max-w-3xl p-8">
      <div className="mb-6 rounded-md border border-neutral-800 bg-neutral-900/40 px-3 py-2 text-xs text-neutral-400">
        Shared read-only view · expires {fmt(link.expires_at)}
      </div>

      <header className="mb-6">
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <span className="font-mono">{formatDecisionRef(decision.number)}</span>
          <span className="rounded border border-neutral-700 px-1.5 py-0.5">
            {TYPE_LABEL[decision.decision_type] ?? "OTHR"}
          </span>
          <span className="uppercase">{decision.status}</span>
          {decision.decided_at ? <span>· decided {fmt(decision.decided_at)}</span> : null}
        </div>
        <h1 className="mt-2 text-xl font-semibold">{decision.title}</h1>
        {decision.statement ? (
          <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-200">{decision.statement}</p>
        ) : null}
        {decision.context ? (
          <div className="mt-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Why
            </h2>
            <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-300">{decision.context}</p>
          </div>
        ) : null}
      </header>

      {evidence?.length ? (
        <section className="mb-6">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            Evidence
          </h2>
          <ul className="space-y-1 text-sm">
            {evidence.map((e, i) => (
              <li key={`${e.kind}-${i}`} className="text-neutral-300">
                <span className="text-neutral-500">{e.kind}</span>{" "}
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noopener noreferrer" className="underline">
                    {e.external_ref ?? e.title ?? e.url}
                  </a>
                ) : (
                  (e.external_ref ?? e.title ?? "")
                )}
                {e.excerpt ? (
                  <blockquote className="mt-1 border-l-2 border-neutral-700 pl-2 text-xs text-neutral-400">
                    {e.excerpt}
                  </blockquote>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
          Timeline
        </h2>
        <ol className="space-y-3 border-l border-neutral-800 pl-4">
          {(events ?? []).map((ev) => {
            // An external reader has the least context: a retracted event must never
            // read as current.
            const isRetracted = retracted.has(ev.id);
            return (
              <li key={ev.id} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-neutral-600" />
                <div className="text-xs text-neutral-500">
                  <span className="uppercase text-neutral-400">
                    {ev.event_type.replace(/_/g, " ")}
                  </span>{" "}
                  · {fmt(ev.occurred_at)}
                  {Date.parse(ev.recorded_at) - Date.parse(ev.occurred_at) > 7 * 86_400_000
                    ? ` · recorded ${fmt(ev.recorded_at)}`
                    : ""}
                  {ev.actor_kind === "system" ? " · system" : ""}
                  {isRetracted ? <span className="text-amber-500"> · retracted</span> : null}
                </div>
                {ev.body ? (
                  <p
                    className={`mt-0.5 whitespace-pre-wrap text-sm ${
                      isRetracted ? "text-neutral-500 line-through" : "text-neutral-300"
                    }`}
                  >
                    {ev.body}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      <footer className="mt-10 border-t border-neutral-800 pt-4 text-xs text-neutral-600">
        Recorded in Dex — a decision log with a living timeline.
      </footer>
    </main>
  );
}
