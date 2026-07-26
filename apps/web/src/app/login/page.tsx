"use client";

import { useActionState } from "react";
import { type AuthState, signIn, signUp } from "./actions";

const initial: AuthState = {};

export default function LoginPage() {
  const [signInState, signInAction, signInPending] = useActionState(signIn, initial);
  const [signUpState, signUpAction, signUpPending] = useActionState(signUp, initial);
  const state = signUpState.error || signUpState.message ? signUpState : signInState;

  return (
    <main className="flex min-h-full items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <h1 className="font-mono text-2xl font-bold tracking-tight">dex</h1>
          <p className="mt-1 text-sm text-neutral-400">Decision log with a living timeline.</p>
        </div>

        <form className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-neutral-400">Email</span>
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-neutral-400">Password</span>
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="current-password"
              className="w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-neutral-400"
            />
          </label>

          {state.error ? <p className="text-sm text-red-400">{state.error}</p> : null}
          {state.message ? <p className="text-sm text-emerald-400">{state.message}</p> : null}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              formAction={signInAction}
              disabled={signInPending || signUpPending}
              className="flex-1 rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white disabled:opacity-50"
            >
              {signInPending ? "Signing in…" : "Sign in"}
            </button>
            <button
              type="submit"
              formAction={signUpAction}
              disabled={signInPending || signUpPending}
              className="flex-1 rounded-md border border-neutral-700 px-3 py-2 text-sm font-medium hover:border-neutral-400 disabled:opacity-50"
            >
              {signUpPending ? "Creating…" : "Create account"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
