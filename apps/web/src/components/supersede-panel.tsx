"use client";

import Link from "next/link";
import { useActionState } from "react";
import { type ActionState, supersedeDecision } from "@/actions/decisions";
import {
  inputClass,
  labelClass,
  secondaryButtonClass,
  summaryClass,
} from "@/components/form-styles";

// Superseding is three writes behind one gesture (relation + system event on the
// predecessor + optionally the successor itself), so it goes through the RPC.

const initial: ActionState = {};

export function SupersedePanel({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(supersedeDecision, initial);

  return (
    <details className="rounded-lg border border-neutral-800 p-3">
      <summary className={summaryClass}>Mark superseded</summary>
      <form action={action} className="mt-3 space-y-2">
        <input type="hidden" name="decisionId" value={decisionId} />
        <label className="block">
          <span className={labelClass}>Existing successor</span>
          <input name="successorRef" placeholder="DEC-141" className={inputClass} />
        </label>
        <p className="text-center text-[11px] uppercase tracking-wide text-neutral-600">or</p>
        <label className="block">
          <span className={labelClass}>Title of the new decision</span>
          <input
            name="newTitle"
            placeholder="Restore same-campaign idempotency"
            className={inputClass}
          />
        </label>
        <input name="note" placeholder="Note (optional)" className={inputClass} />

        {state.error ? <p className="text-xs text-red-400">{state.error}</p> : null}
        {state.ok && state.message ? (
          <p className="text-xs text-emerald-400">
            {state.message}{" "}
            {state.path ? (
              <Link href={state.path} prefetch={false} className="underline">
                view
              </Link>
            ) : null}
          </p>
        ) : null}

        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          {pending ? "Superseding…" : "Supersede"}
        </button>
      </form>
    </details>
  );
}
