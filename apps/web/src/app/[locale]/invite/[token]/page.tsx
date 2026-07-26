import { notFound } from "next/navigation";
import { Link } from "@/components/link";
import { buttonClass, primaryButtonClass } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { createClient } from "@/lib/supabase/server";
import { AcceptForm } from "./accept-form";
import { lookupInvitation } from "./actions";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  if (!isLocale(locale)) notFound();
  const dict = await getDictionary(locale);
  const copy = dict.settings.invite;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <main className="flex min-h-full items-center justify-center p-8">
        <div className="w-full max-w-sm space-y-4">
          <h1 className="font-display text-2xl tracking-tight">dex</h1>
          <p className="text-sm text-ink-soft">{copy.needAccount}</p>
          <Link
            href={`/login?next=/invite/${encodeURIComponent(token)}`}
            prefetch={false}
            className={`${primaryButtonClass} px-3 py-2 text-sm`}
          >
            {dict.settings.login.signIn}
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
              {copy.invited(invitation.workspaceName, invitation.role)}
            </p>
            <AcceptForm token={token} label={copy.join(invitation.workspaceName)} />
          </>
        ) : (
          <>
            <p className="text-sm text-ink-soft">{copy.invalidFor(user.email ?? "")}</p>
            <Link href="/" prefetch={false} className={`${buttonClass} px-3 py-2 text-sm`}>
              {copy.goToDex}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
