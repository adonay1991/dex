"use client";

import { useActionState, useState } from "react";
import { createToken, type TokenState } from "./actions";

const initial: TokenState = {};

export function TokenForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(createToken, initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
        <label className="flex-1 min-w-48">
          <span className="mb-1 block text-xs font-medium text-neutral-400">Name</span>
          <input
            name="name"
            required
            maxLength={100}
            placeholder="laptop CLI"
            className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
          />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-neutral-400">Kind</span>
          <select
            name="kind"
            defaultValue="personal"
            className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
          >
            <option value="personal">Personal (dexp_ · 365 days)</option>
            <option value="agent">Agent (dexw_ · capture only · 90 days)</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create token"}
        </button>
      </form>

      {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}

      {state.createdToken ? (
        <div className="rounded-md border border-amber-700/60 bg-amber-950/30 p-4">
          <p className="text-sm font-medium text-amber-200">
            Copy “{state.createdName}” now — it is shown once and never again.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-100">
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
              className="rounded-md border border-neutral-700 px-3 py-2 text-xs hover:border-neutral-400"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-2 text-xs text-amber-200/70">
            Agent tokens go in agent sessions; never paste a personal token there.
          </p>
        </div>
      ) : null}
    </div>
  );
}
