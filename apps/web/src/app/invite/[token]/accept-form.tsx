"use client";

import { useActionState } from "react";
import { type AcceptState, acceptInvitation } from "./actions";

const initial: AcceptState = {};

export function AcceptForm({ token, label }: { token: string; label: string }) {
  const [state, action, pending] = useActionState(acceptInvitation, initial);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-50"
      >
        {pending ? "Joining…" : label}
      </button>
      {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}
    </form>
  );
}
