"use client";

import { DECISION_TYPES, type DecisionType } from "@dex/core";
import { useActionState } from "react";
import { type ActionState, updateDecisionHeader } from "@/actions/decisions";
import { inputClass, labelClass, primaryButtonClass, summaryClass } from "@/components/form-styles";
import { useDict } from "@/i18n/provider";

// The header is the only editable surface of a decision, and editing it appends a
// `clarified` event (DESIGN §6.4) — curation never rewrites history silently, which is
// why the control says correction rather than edit.

const initial: ActionState = {};

export function HeaderEditor({
  decisionId,
  title,
  statement,
  context,
  tags,
  decisionType,
  reviewBy,
  workUnit,
}: {
  decisionId: string;
  title: string;
  statement: string | null;
  context: string | null;
  tags: string[];
  decisionType: DecisionType;
  reviewBy: string | null;
  workUnit: string | null;
}) {
  const dict = useDict();
  const t = dict.record.editor;
  const [state, action, pending] = useActionState(updateDecisionHeader, initial);

  return (
    <details className="mt-4">
      <summary className={summaryClass}>{t.summary}</summary>
      <form
        action={action}
        className="mt-3 max-w-3xl space-y-3 rounded-[3px] border border-paper-line bg-paper-edge/60 p-4"
      >
        <input type="hidden" name="decisionId" value={decisionId} />

        <label className="block">
          <span className={labelClass}>{t.title}</span>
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
          <span className={labelClass}>{t.statement}</span>
          <textarea
            name="statement"
            rows={3}
            maxLength={2000}
            defaultValue={statement ?? ""}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className={labelClass}>{t.context}</span>
          <textarea name="context" rows={4} defaultValue={context ?? ""} className={inputClass} />
        </label>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className={labelClass}>{t.kind}</span>
            <select name="decisionType" defaultValue={decisionType} className={inputClass}>
              {DECISION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {dict.decisionTypes[type]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>{t.reviewBy}</span>
            <input
              type="date"
              name="reviewBy"
              defaultValue={reviewBy ?? ""}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>{t.tags}</span>
            <input name="tags" defaultValue={tags.join(", ")} className={inputClass} />
          </label>
        </div>

        <label className="block">
          <span className={labelClass}>{t.workUnit}</span>
          <input
            name="workUnit"
            maxLength={300}
            autoComplete="off"
            spellCheck={false}
            defaultValue={workUnit ?? ""}
            className={`${inputClass} font-mono`}
          />
        </label>

        <p className="text-ink-faint text-xs">{t.note}</p>

        {state.error ? <p className="text-ink-challenged text-sm">{state.error}</p> : null}
        {state.warning ? <p className="text-sm text-stamp">{state.warning}</p> : null}
        {state.ok && state.message ? (
          <p className="text-ink-decided text-sm">{state.message}</p>
        ) : null}

        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? t.pending : t.submit}
        </button>
      </form>
    </details>
  );
}
