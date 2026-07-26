"use client";

import { useActionState } from "react";
import { type ActionState, addRelation, attachEvidence } from "@/actions/decisions";
import { inputClass, labelClass, secondaryButtonClass } from "@/components/form-styles";

const initial: ActionState = {};

/**
 * One smart input for every kind of evidence (DESIGN §6): paste and press enter. What is
 * not recognised as a ref is kept verbatim as a chat excerpt instead of being rejected.
 */
export function EvidenceInput({ decisionId, eventId }: { decisionId: string; eventId?: string }) {
  const [state, action, pending] = useActionState(attachEvidence, initial);

  return (
    <form action={action} className="mt-2 space-y-1.5">
      <input type="hidden" name="decisionId" value={decisionId} />
      {eventId ? <input type="hidden" name="eventId" value={eventId} /> : null}
      <input
        name="evidence"
        required
        className={inputClass}
        placeholder="paste a PR, SHA, AB#, URL, meeting:YYYY-MM-DD or text excerpt"
      />
      {state.error ? <p className="text-xs text-red-400">{state.error}</p> : null}
      {state.ok && state.message ? (
        <p className="text-xs text-emerald-400">{state.message}</p>
      ) : null}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Attaching…" : "Attach evidence"}
      </button>
    </form>
  );
}

export function RelationInput({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(addRelation, initial);

  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="decisionId" value={decisionId} />
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={labelClass}>Relation</span>
          <select name="relationType" defaultValue="depends_on" className={inputClass}>
            <option value="depends_on">depends on</option>
            <option value="conflicts_with">conflicts with</option>
            <option value="reinstates">reinstates</option>
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>Decision</span>
          <input name="targetRef" required placeholder="DEC-141" className={inputClass} />
        </label>
      </div>
      <input name="note" placeholder="Note (optional)" className={inputClass} />
      {state.error ? <p className="text-xs text-red-400">{state.error}</p> : null}
      {state.ok && state.message ? (
        <p className="text-xs text-emerald-400">{state.message}</p>
      ) : null}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Linking…" : "Add relation"}
      </button>
    </form>
  );
}
