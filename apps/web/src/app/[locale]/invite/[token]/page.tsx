import { Link } from "@/components/link";
import { buttonClass, primaryButtonClass } from "@/components/ui";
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
          <h1 className="font-display text-2xl tracking-tight">dex</h1>
          <p className="text-sm text-ink-soft">
            You need an account before you can join a workspace. Sign in (or create an account) and
            then open this invitation link again.
          </p>
          <Link
            href={`/login?next=/invite/${encodeURIComponent(token)}`}
            prefetch={false}
            className={`${primaryButtonClass} px-3 py-2 text-sm`}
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
        <h1 className="font-display text-2xl tracking-tight">dex</h1>
        {invitation ? (
          <>
            <p className="text-sm text-ink-soft">
              You were invited to <strong>{invitation.workspaceName}</strong> as{" "}
              <span className="font-mono text-xs">{invitation.role}</span>.
            </p>
            <AcceptForm token={token} label={`Join ${invitation.workspaceName}`} />
          </>
        ) : (
          <>
            <p className="text-sm text-ink-soft">
              This invitation link is not valid for {user.email} — it may have expired, been used
              already, or been sent to a different address.
            </p>
            <Link href="/" prefetch={false} className={`${buttonClass} px-3 py-2 text-sm`}>
              Go to dex
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
