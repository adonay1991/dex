"use client";

import { useActionState } from "react";
import { type ActionState, addRelation, attachEvidence } from "@/actions/decisions";
import { inputClass, labelClass, secondaryButtonClass } from "@/components/form-styles";
import { useDict } from "@/i18n/provider";

const initial: ActionState = {};

/**
 * One smart input for every kind of evidence (DESIGN §6): paste and press enter. What is
 * not recognised as a ref is kept verbatim as a chat excerpt instead of being rejected.
 */
export function EvidenceInput({ decisionId, eventId }: { decisionId: string; eventId?: string }) {
  const [state, action, pending] = useActionState(attachEvidence, initial);
  const t = useDict().record.evidence;

  return (
    <form action={action} className="mt-3 space-y-1.5">
      <input type="hidden" name="decisionId" value={decisionId} />
      {eventId ? <input type="hidden" name="eventId" value={eventId} /> : null}
      <input name="evidence" required className={inputClass} placeholder={t.placeholder} />
      {state.error ? <p className="text-ink-challenged text-xs">{state.error}</p> : null}
      {state.ok && state.message ? (
        <p className="text-ink-decided text-xs">{state.message}</p>
      ) : null}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? t.submitting : t.submit}
      </button>
    </form>
  );
}

export function RelationInput({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(addRelation, initial);
  const t = useDict().record.relations;

  return (
    <form action={action} className="mt-3 space-y-2">
      <input type="hidden" name="decisionId" value={decisionId} />
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={labelClass}>{t.typeLabel}</span>
          <select name="relationType" defaultValue="depends_on" className={inputClass}>
            <option value="depends_on">{t.dependsOn}</option>
            <option value="conflicts_with">{t.conflictsWith}</option>
            <option value="reinstates">{t.reinstates}</option>
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>{t.targetLabel}</span>
          <input name="targetRef" required placeholder="DEC-141" className={inputClass} />
        </label>
      </div>
      <input name="note" placeholder={t.notePlaceholder} className={inputClass} />
      {state.error ? <p className="text-ink-challenged text-xs">{state.error}</p> : null}
      {state.ok && state.message ? (
        <p className="text-ink-decided text-xs">{state.message}</p>
      ) : null}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? t.submitting : t.submit}
      </button>
    </form>
  );
}
