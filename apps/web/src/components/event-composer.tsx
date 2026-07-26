"use client";

import { appendableEventTypes, type DecisionEventType, type DecisionStatus } from "@dex/core";
import { useActionState, useState } from "react";
import { type ActionState, appendEvent } from "@/actions/decisions";
import { inputClass, labelClass, primaryButtonClass } from "@/components/form-styles";
import { SectionLabel } from "@/components/ui";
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
      <SectionLabel>Record what happened</SectionLabel>
      <input type="hidden" name="decisionId" value={decisionId} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Entry type</span>
          <select
            name="eventType"
            value={eventType}
            onChange={(event) => setEventType(event.target.value as DecisionEventType)}
            className={inputClass}
          >
            {options.map((type) => (
              <option key={type} value={type}>
                {eventLabel(type)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>When it happened (optional)</span>
          <input type="date" name="occurredAt" className={inputClass} />
        </label>
      </div>

      {eventType === "review_extended" ? (
        <label className="block">
          <span className={labelClass}>New review date</span>
          <input type="date" name="reviewBy" required className={inputClass} />
        </label>
      ) : null}

      <label className="block">
        <span className={labelClass}>What happened</span>
        <textarea
          name="body"
          rows={3}
          maxLength={20_000}
          className={inputClass}
          placeholder="Add to the record…"
        />
      </label>

      <label className="block">
        <span className={labelClass}>Evidence pinned to this entry (one per line)</span>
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
        {pending ? "Recording…" : "Record entry"}
      </button>
    </form>
  );
}
