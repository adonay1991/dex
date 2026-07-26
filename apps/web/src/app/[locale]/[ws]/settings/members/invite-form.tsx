"use client";

import { useActionState, useState } from "react";
import { buttonClass, fieldClass, fieldLabelClass, primaryButtonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type InviteState, inviteMember } from "./actions";

const initial: InviteState = {};

export function InviteForm({ workspaceSlug }: { workspaceSlug: string }) {
  const dict = useDict();
  const copy = dict.settings.members;
  const [state, action, pending] = useActionState(inviteMember, initial);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
        <label className="min-w-56 flex-1">
          <span className={fieldLabelClass}>{copy.email}</span>
          <input name="email" type="email" required className={fieldClass} />
        </label>
        <label>
          <span className={fieldLabelClass}>{copy.role}</span>
          {/* Roles are contract values (DESIGN §3), the same word in every language. */}
          <select name="role" defaultValue="member" className={fieldClass}>
            <option value="member">member</option>
            <option value="viewer">viewer</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? copy.submitting : copy.submit}
        </button>
      </form>

      {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}

      {state.inviteUrl ? (
        <div className="border-l-2 border-stamp bg-paper-edge p-4">
          <p className="font-display text-base leading-snug">
            {copy.createdHeading(state.email ?? "")}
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
              {copied ? dict.common.copied : dict.common.copy}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
