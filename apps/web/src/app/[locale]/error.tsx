"use client";

import { buttonClass } from "@/components/ui";

// Server Actions that must not report a false success — revoking a share link, a token or
// an invitation — throw instead of returning state, because a <form action> gives them
// nowhere to put it. Without this boundary that message only existed in the dev overlay:
// in production the reader got Next's generic screen and no idea whether the thing they
// revoked is still alive.
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-12">
      <p className="margin-note text-ink-challenged">Errata</p>
      <p className="mt-2 font-display text-2xl leading-snug">That did not go through.</p>
      <p className="prose-record mt-3 text-sm">{error.message}</p>
      {error.digest ? <p className="margin-note mt-3">Reference {error.digest}</p> : null}
      <p className="mt-6">
        <button type="button" onClick={reset} className={buttonClass}>
          Try again
        </button>
      </p>
    </div>
  );
}
