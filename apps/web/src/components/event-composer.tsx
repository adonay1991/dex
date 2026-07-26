"use client";

import { appendableEventTypes, type DecisionEventType, type DecisionStatus } from "@dex/core";
import { useActionState, useState } from "react";
import { type ActionState, appendEvent } from "@/actions/decisions";
import { inputClass, labelClass, primaryButtonClass } from "@/components/form-styles";
import { SectionLabel } from "@/components/ui";
import { useI18n } from "@/i18n/provider";
import { eventLabel } from "@/lib/format";

// The thread is append-only: this composer only ever adds. Which event types are on
// offer depends on the projected status — a terminal decision accepts the posthumous
// record (clarified / noted / consequence observed) but cannot be resurrected.
// `retracted` is deliberately absent: retracting targets one concrete event.

const initial: ActionState = {};

export function EventComposer({
  decisionId,
  status,
}: {
  decisionId: string;
  status: DecisionStatus;
}) {
  // The whole pair, not just the dictionary: `eventLabel` is shared with the server and
  // takes the reader's language as an argument rather than reading a hook of its own.
  const i18n = useI18n();
  const t = i18n.dict.record.composer;
  const [state, action, pending] = useActionState(appendEvent, initial);
  const options = appendableEventTypes(status).filter((type) => type !== "retracted");
  const [eventType, setEventType] = useState<DecisionEventType>(
    options.includes("noted") ? "noted" : (options[0] ?? "noted"),
  );

  return (
    <form
      action={action}
      className="space-y-3 rounded-[3px] border border-paper-line bg-paper-edge/60 p-4"
    >
      <SectionLabel>{t.heading}</SectionLabel>
      <input type="hidden" name="decisionId" value={decisionId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>{t.entryType}</span>
          <select
            name="eventType"
            value={eventType}
            onChange={(event) => setEventType(event.target.value as DecisionEventType)}
            className={inputClass}
          >
            {options.map((type) => (
              <option key={type} value={type}>
                {eventLabel(type, i18n)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t.occurredAt}</span>
          <input type="date" name="occurredAt" className={inputClass} />
        </label>
      </div>

      {eventType === "review_extended" ? (
        <label className="block">
          <span className={labelClass}>{t.reviewBy}</span>
          <input type="date" name="reviewBy" required className={inputClass} />
        </label>
      ) : null}

      <label className="block">
        <span className={labelClass}>{t.body}</span>
        <textarea
          name="body"
          rows={3}
          maxLength={20_000}
          className={inputClass}
          placeholder={t.bodyPlaceholder}
        />
      </label>

      <label className="block">
        <span className={labelClass}>{t.links}</span>
        <textarea
          name="links"
          rows={2}
          className={inputClass}
          placeholder="https://github.com/org/repo/pull/470"
        />
      </label>

      {state.error ? <p className="text-ink-challenged text-sm">{state.error}</p> : null}
      {state.warning ? <p className="text-sm text-stamp">{state.warning}</p> : null}
      {state.ok && state.message ? (
        <p className="text-ink-decided text-sm">{state.message}</p>
      ) : null}

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? t.pending : t.submit}
      </button>
    </form>
  );
}
