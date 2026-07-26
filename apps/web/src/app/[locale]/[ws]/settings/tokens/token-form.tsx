"use client";

import { useActionState, useState } from "react";
import { buttonClass, fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { createToken, type TokenState } from "./actions";

const initial: TokenState = {};

export function TokenForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(createToken, initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
        <label className="min-w-48 flex-1">
          <span className={fieldLabelClass}>Name</span>
          <input
            name="name"
            required
            maxLength={100}
            placeholder="laptop CLI"
            className={fieldClass}
          />
        </label>
        <label>
          <span className={fieldLabelClass}>Kind</span>
          <select name="kind" defaultValue="personal" className={fieldClass}>
            <option value="personal">Personal · dexp_ · 365 days</option>
            <option value="agent">Agent · dexw_ · capture only · 90 days</option>
          </select>
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Issuing…" : "Issue token"}
        </button>
      </form>

      {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

      {/* Shown once, then never again: inked in the margin like a notice that must be
          acted on before the page is turned. */}
      {state.createdToken ? (
        <div className="border-l-2 border-stamp bg-paper-edge p-4">
          <p className="font-display text-base leading-snug">
            Copy “{state.createdName}” now — it is shown once and never again.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-[3px] border border-paper-line bg-paper px-3 py-2 font-mono text-xs">
              {state.createdToken}
            </code>
            <button
              type="button"
              onClick={() => {
                const token = state.createdToken;
                if (!token) return;
                navigator.clipboard.writeText(token).then(
                  () => setCopied(true),
                  () => setCopied(false),
                );
              }}
              className={buttonClass}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-3 text-xs text-ink-soft">
            Agent tokens go in agent sessions; never paste a personal token there.
          </p>
        </div>
      ) : null}
    </div>
  );
}
