"use client";

import { useActionState } from "react";
import { createShareLink, type ShareState } from "@/actions/share";
import { CopyLink } from "@/components/copy-link";
import { buttonClass, fieldClass, Rule, SectionLabel } from "@/components/ui";
import { useDict } from "@/i18n/provider";

const initial: ShareState = {};

/**
 * Read-only share link for a counterparty without an account (the CRM-team case):
 * the token is shown once, right here, and expires on its own.
 */
/** The lifetimes offered, in days. Rendered through the dictionary so 30 reads "30 días". */
const LIFETIMES = [7, 30, 90] as const;

export function SharePanel({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(createShareLink, initial);
  const t = useDict().record.share;

  return (
    <section>
      <SectionLabel>{t.heading}</SectionLabel>
      <Rule className="mb-2" />
      {state.url ? (
        <div className="space-y-2">
          <code className="block break-all rounded-[3px] border border-paper-line bg-paper-edge px-2 py-1.5 font-mono text-[0.6875rem] text-ink-soft">
            {state.url}
          </code>
          <CopyLink url={state.url} label={t.copy} />
          <p className="text-ink-faint text-xs leading-relaxed">{t.shownOnce}</p>
        </div>
      ) : (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="decisionId" value={decisionId} />
          <label className="sr-only" htmlFor="share-days">
            {t.lifetime}
          </label>
          <div className="w-28">
            <select id="share-days" name="days" defaultValue="30" className={fieldClass}>
              {LIFETIMES.map((days) => (
                <option key={days} value={days}>
                  {t.days(days)}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={pending} className={buttonClass}>
            {pending ? t.issuing : t.issue}
          </button>
        </form>
      )}
      {state.error ? <p className="mt-1 text-ink-challenged text-xs">{state.error}</p> : null}
    </section>
  );
}
