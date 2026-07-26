import { formatDecisionRef } from "@dex/core";
import { notFound } from "next/navigation";
import { revokeShareLink } from "@/actions/share";
import { Link } from "@/components/link";
import { Docket, SectionLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// The panel that creates share links promises they are revocable here — so here they are.
// A leaked link must be killable without opening a SQL client.

const revokeButtonClass =
  "inline-flex items-center rounded-[3px] border border-paper-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:border-ink-challenged hover:text-ink-challenged";

function fmt(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

export default async function SharesPage({
  params,
}: {
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const copy = (await getDictionary(locale)).settings.shareLinks;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data: links } = await supabase
    .from("share_link")
    // Composite foreign key: embed by TABLE name (`decision`), never by column
    // (`decision:decision_id`) — the latter fails with PGRST200 and returns nothing.
    .select("id, token_prefix, created_at, expires_at, revoked_at, decision(number, title)")
    .eq("workspace_id", workspace.id)
    .order("created_at", { ascending: false });

  const rows = links ?? [];
  const now = Date.now();

  return (
    <section>
      <SectionLabel>{copy.heading}</SectionLabel>
      <p className="mb-6 max-w-xl text-sm text-ink-soft">{copy.intro}</p>

      {rows.length === 0 ? (
        <p className="font-display text-ink-soft">{copy.empty}</p>
      ) : (
        <ul>
          {rows.map((link) => {
            const decision = link.decision as unknown as { number: number; title: string } | null;
            const expired = Date.parse(link.expires_at) < now;
            const state = link.revoked_at
              ? { mark: "◌", label: copy.stateRevoked, ink: "text-ink-closed" }
              : expired
                ? { mark: "◌", label: copy.stateExpired, ink: "text-ink-closed" }
                : { mark: "●", label: copy.stateActive, ink: "text-ink-decided" };
            return (
              <li key={link.id} className="ledger-row">
                <div className="flex flex-wrap items-baseline gap-x-2 sm:flex-col sm:gap-0.5">
                  <Docket>{link.token_prefix}…</Docket>
                  <span className="margin-note text-ink-soft whitespace-nowrap">
                    {copy.issued(fmt(link.created_at))}
                  </span>
                </div>

                <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    {decision ? (
                      <Link
                        href={`/${workspace.slug}/d/${formatDecisionRef(decision.number)}`}
                        prefetch={false}
                        className="font-display text-[1.0625rem] leading-snug transition-colors hover:text-stamp"
                      >
                        <span className="font-mono text-sm">
                          {formatDecisionRef(decision.number)}
                        </span>{" "}
                        {decision.title}
                      </Link>
                    ) : (
                      <p className="font-display text-ink-soft">{copy.decisionDeleted}</p>
                    )}
                    <p className={`mt-1 text-xs ${state.ink}`}>
                      <span aria-hidden="true">{state.mark}</span> {state.label}
                      <span className="text-ink-soft">
                        {" · "}
                        {expired
                          ? copy.expired(fmt(link.expires_at))
                          : copy.expires(fmt(link.expires_at))}
                      </span>
                    </p>
                  </div>
                  {link.revoked_at || expired ? null : (
                    <form action={revokeShareLink}>
                      <input type="hidden" name="shareId" value={link.id} />
                      <button type="submit" className={revokeButtonClass}>
                        {copy.revoke}
                      </button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
