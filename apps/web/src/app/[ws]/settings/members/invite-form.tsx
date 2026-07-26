"use client";

import { useActionState, useState } from "react";
import { type InviteState, inviteMember } from "./actions";

const initial: InviteState = {};

export function InviteForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(inviteMember, initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
        <label className="flex-1 min-w-56">
          <span className="mb-1 block text-xs font-medium text-neutral-400">Email</span>
          <input
            name="email"
            type="email"
            required
            className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
          />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-neutral-400">Role</span>
          <select
            name="role"
            defaultValue="member"
            className="rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
          >
            <option value="member">member</option>
            <option value="viewer">viewer</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create invite link"}
        </button>
      </form>

      {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}

      {state.inviteUrl ? (
        <div className="rounded-md border border-amber-700/60 bg-amber-950/30 p-4">
          <p className="text-sm font-medium text-amber-200">
            Send this link to {state.email} — it is shown once and expires in 7 days.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-neutral-950 px-3 py-2 font-mono text-xs text-neutral-100">
              {state.inviteUrl}
            </code>
            <button
              type="button"
              onClick={() => {
                const url = state.inviteUrl;
                if (!url) return;
                navigator.clipboard.writeText(url).then(
                  () => setCopied(true),
                  () => setCopied(false),
                );
              }}
              className="rounded-md border border-neutral-700 px-3 py-2 text-xs hover:border-neutral-400"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
