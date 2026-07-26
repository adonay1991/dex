import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AcceptForm } from "./accept-form";
import { lookupInvitation } from "./actions";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <main className="flex min-h-full items-center justify-center p-8">
        <div className="w-full max-w-sm space-y-4">
          <h1 className="font-mono text-2xl font-bold tracking-tight">dex</h1>
          <p className="text-sm text-neutral-400">
            You need an account before you can join a workspace. Sign in (or create an account) and
            then open this invitation link again.
          </p>
          <Link
            href={`/login?next=/invite/${encodeURIComponent(token)}`}
            prefetch={false}
            className="inline-block rounded-md bg-neutral-100 px-3 py-2 text-sm font-medium text-neutral-950 hover:bg-white"
          >
            Sign in
          </Link>
        </div>
      </main>
    );
  }

  // Resolves to null for unknown, expired, used or not-yours links alike — the page
  // never tells a stranger whether a token exists.
  const invitation = await lookupInvitation(token, user.email);

  return (
    <main className="flex min-h-full items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-4">
        <h1 className="font-mono text-2xl font-bold tracking-tight">dex</h1>
        {invitation ? (
          <>
            <p className="text-sm text-neutral-300">
              You were invited to <strong>{invitation.workspaceName}</strong> as{" "}
              <span className="font-mono text-xs">{invitation.role}</span>.
            </p>
            <AcceptForm token={token} label={`Join ${invitation.workspaceName}`} />
          </>
        ) : (
          <>
            <p className="text-sm text-neutral-400">
              This invitation link is not valid for {user.email} — it may have expired, been used
              already, or been sent to a different address.
            </p>
            <Link
              href="/"
              prefetch={false}
              className="inline-block rounded-md border border-neutral-700 px-3 py-2 text-sm hover:border-neutral-400"
            >
              Go to dex
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
