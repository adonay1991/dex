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
// predecessor + optionally the successor itself), so it goes through the RPC. It is the
// gesture that stamps a record closed, hence its own drawer rather than an entry type.

const initial: ActionState = {};

export function SupersedePanel({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(supersedeDecision, initial);

  return (
    <details>
      <summary className={summaryClass}>Close this record as superseded</summary>
      <form
        action={action}
        className="mt-3 space-y-2 rounded-[3px] border border-paper-line bg-paper-edge/60 p-4"
      >
        <input type="hidden" name="decisionId" value={decisionId} />
        <label className="block">
          <span className={labelClass}>Existing successor</span>
          <input name="successorRef" placeholder="DEC-141" className={inputClass} />
        </label>
        <p className="margin-note text-center">or</p>
        <label className="block">
          <span className={labelClass}>Title of the new decision</span>
          <input
            name="newTitle"
            placeholder="Restore same-campaign idempotency"
            className={inputClass}
          />
        </label>
        <input name="note" placeholder="Note (optional)" className={inputClass} />

        {state.error ? <p className="text-ink-challenged text-xs">{state.error}</p> : null}
        {state.ok && state.message ? (
          <p className="text-ink-decided text-xs">
            {state.message}{" "}
            {state.path ? (
              <Link
                href={state.path}
                prefetch={false}
                className="text-stamp underline underline-offset-2"
              >
                view
              </Link>
            ) : null}
          </p>
        ) : null}

        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          {pending ? "Stamping…" : "Mark superseded"}
        </button>
      </form>
    </details>
  );
}
