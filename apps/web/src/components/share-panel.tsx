"use client";

import { useActionState } from "react";
import { createShareLink, type ShareState } from "@/actions/share";
import { CopyLink } from "@/components/copy-link";

const initial: ShareState = {};

/**
 * Read-only share link for a counterparty without an account (the CRM-team case):
 * the token is shown once, right here, and expires on its own.
 */
export function SharePanel({ decisionId }: { decisionId: string }) {
  const [state, action, pending] = useActionState(createShareLink, initial);

  return (
    <section>
      <h2 className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
        Share externally
      </h2>
      {state.url ? (
        <div className="mt-2 space-y-1.5">
          <code className="block break-all rounded border border-neutral-800 bg-neutral-900 p-2 text-[11px] text-neutral-300">
            {state.url}
          </code>
          <CopyLink url={state.url} label="Copy share link" />
          <p className="text-[11px] text-neutral-600">
            Shown once. Read-only, expires automatically, revocable from Settings → Share links.
          </p>
        </div>
      ) : (
        <form action={action} className="mt-2 flex items-center gap-2">
          <input type="hidden" name="decisionId" value={decisionId} />
          <select
            name="days"
            defaultValue="30"
            className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs"
          >
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
          </select>
          <button
            type="submit"
            disabled={pending}
            className="rounded border border-neutral-700 px-2 py-1 text-xs hover:border-neutral-400 disabled:opacity-50"
          >
            {pending ? "Creating…" : "Create link"}
          </button>
        </form>
      )}
      {state.error ? <p className="mt-1 text-xs text-red-400">{state.error}</p> : null}
    </section>
  );
}
