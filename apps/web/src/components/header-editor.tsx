"use client";

import { DECISION_TYPES, type DecisionType } from "@dex/core";
import { useActionState } from "react";
import { type ActionState, updateDecisionHeader } from "@/actions/decisions";
import { inputClass, labelClass, primaryButtonClass, summaryClass } from "@/components/form-styles";

// The header is the only editable surface of a decision, and editing it appends a
// `clarified` event (DESIGN §6.4) — curation never rewrites history silently.

const initial: ActionState = {};

export function HeaderEditor({
  decisionId,
  title,
  statement,
  context,
  tags,
  decisionType,
  reviewBy,
}: {
  decisionId: string;
  title: string;
  statement: string | null;
  context: string | null;
  tags: string[];
  decisionType: DecisionType;
  reviewBy: string | null;
}) {
  const [state, action, pending] = useActionState(updateDecisionHeader, initial);

  return (
    <details className="mt-4 rounded-lg border border-neutral-800 p-3">
      <summary className={summaryClass}>Edit header</summary>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="decisionId" value={decisionId} />

        <label className="block">
          <span className={labelClass}>Title</span>
          <input
            name="title"
            required
            minLength={3}
            maxLength={200}
            defaultValue={title}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className={labelClass}>What was decided</span>
          <textarea
            name="statement"
            rows={3}
            maxLength={2000}
            defaultValue={statement ?? ""}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className={labelClass}>Why (context at the time)</span>
          <textarea name="context" rows={4} defaultValue={context ?? ""} className={inputClass} />
        </label>

        <div className="grid grid-cols-3 gap-3">
          <label className="block">
            <span className={labelClass}>Type</span>
            <select name="decisionType" defaultValue={decisionType} className={inputClass}>
              {DECISION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Review by</span>
            <input
              type="date"
              name="reviewBy"
              defaultValue={reviewBy ?? ""}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Tags (comma separated)</span>
            <input name="tags" defaultValue={tags.join(", ")} className={inputClass} />
          </label>
        </div>

        {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}
        {state.warning ? <p className="text-sm text-amber-400">{state.warning}</p> : null}
        {state.ok && state.message ? (
          <p className="text-sm text-emerald-400">{state.message}</p>
        ) : null}

        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : "Save header"}
        </button>
      </form>
    </details>
  );
}
