"use client";

import { use, useActionState } from "react";
import { fieldClass, fieldLabelClass, primaryButtonClass, Rule } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type AuthState, signIn, signUp } from "./actions";

const initial: AuthState = {};

// The cover of the archive: the name, one line saying what is kept inside, and the
// smallest possible door.
export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // Someone arriving from an invitation link must come back to it after signing in,
  // instead of landing on the workspace picker. The action re-checks the path.
  const { next } = use(searchParams);
  const dict = useDict();
  const [signInState, signInAction, signInPending] = useActionState(signIn, initial);
  const [signUpState, signUpAction, signUpPending] = useActionState(signUp, initial);
  const state = signUpState.error || signUpState.message ? signUpState : signInState;
  const pending = signInPending || signUpPending;

  return (
    <main className="flex min-h-full items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <h1 className="font-display text-5xl leading-none tracking-tight">dex</h1>
        <p className="mt-4 font-display text-lg leading-snug text-ink-soft">
          {dict.common.tagline}
        </p>

        <Rule className="my-7" />

        <form className="space-y-4">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <label className="block">
            <span className={fieldLabelClass}>{dict.settings.login.email}</span>
            <input name="email" type="email" required autoComplete="email" className={fieldClass} />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>{dict.settings.login.password}</span>
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="current-password"
              className={fieldClass}
            />
          </label>

          {state.error ? <p className="text-sm text-ink-challenged">{state.error}</p> : null}
          {state.message ? <p className="text-sm text-ink-decided">{state.message}</p> : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              formAction={signInAction}
              disabled={pending}
              className={`${primaryButtonClass} px-4 py-2 text-sm`}
            >
              {signInPending ? dict.settings.login.signingIn : dict.settings.login.signIn}
            </button>
            <button
              type="submit"
              formAction={signUpAction}
              disabled={pending}
              className="text-sm text-ink-soft underline-offset-4 transition-colors hover:text-stamp hover:underline disabled:opacity-50"
            >
              {signUpPending ? dict.settings.login.creating : dict.settings.login.createAccount}
            </button>
          </div>
        </form>

        <p className="margin-note text-ink-soft mt-10">{dict.settings.login.footer}</p>
      </div>
    </main>
  );
}
