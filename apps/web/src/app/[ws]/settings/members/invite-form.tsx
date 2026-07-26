"use client";

import { useActionState, useState } from "react";
import { buttonClass, fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { type InviteState, inviteMember } from "./actions";

const initial: InviteState = {};

export function InviteForm({ workspaceSlug }: { workspaceSlug: string }) {
  const [state, action, pending] = useActionState(inviteMember, initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
        <label className="min-w-56 flex-1">
          <span className={fieldLabelClass}>Email</span>
          <input name="email" type="email" required className={fieldClass} />
        </label>
        <label>
          <span className={fieldLabelClass}>Role</span>
          <select name="role" defaultValue="member" className={fieldClass}>
            <option value="member">member</option>
            <option value="viewer">viewer</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Creating…" : "Create invite link"}
        </button>
      </form>

      {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

      {state.inviteUrl ? (
        <div className="border-l-2 border-stamp bg-paper-edge p-4">
          <p className="font-display text-base leading-snug">
            Send this link to {state.email} — it is shown once and expires in seven days.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-[3px] border border-paper-line bg-paper px-3 py-2 font-mono text-xs">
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
              className={buttonClass}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
