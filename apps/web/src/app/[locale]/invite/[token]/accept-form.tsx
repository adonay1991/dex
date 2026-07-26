"use client";

import { useActionState } from "react";
import { primaryButtonClass } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type AcceptState, acceptInvitation } from "./actions";

const initial: AcceptState = {};

export function AcceptForm({ token, label }: { token: string; label: string }) {
  const { invite } = useDict().settings;
  const [state, action, pending] = useActionState(acceptInvitation, initial);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className={`${primaryButtonClass} w-full justify-center px-3 py-2 text-sm`}
      >
        {pending ? invite.joining : label}
      </button>
      {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}
    </form>
  );
}
