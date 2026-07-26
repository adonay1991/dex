import { notFound, redirect } from "next/navigation";
import { signOut } from "@/app/[locale]/login/actions";
import { CommandPalette } from "@/components/command-palette";
import { Link } from "@/components/link";
import { LocaleToggle } from "@/components/locale-toggle";
import { NavLink } from "@/components/nav-link";
import { QuickAdd } from "@/components/quick-add";
import { ThemeToggle } from "@/components/theme-toggle";
import { createClient } from "@/lib/supabase/server";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ws: string }>;
}) {
  const { ws } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const [{ data: projects }, { data: workspaces }, { count: draftCount }] = await Promise.all([
    supabase
      .from("project")
      .select("slug, name")
      .eq("workspace_id", workspace.id)
      .is("archived_at", null)
      .order("name"),
    supabase.from("workspace").select("slug, name").order("name"),
    supabase
      .from("decision")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspace.id)
      .eq("status", "draft"),
  ]);

  // The spine of the archive: sections, then the projects it is divided into, then the
  // other archives. Rendered twice — as a fold-out on narrow screens and as a fixed
  // binding from `lg` up — because a closed <details> cannot be forced open with CSS
  // reliably across engines.
  const spine = (
    <div className="flex flex-1 flex-col gap-7">
      <nav aria-label="Archive" className="space-y-6">
        <ul>
          <li>
            <NavLink href={`/${workspace.slug}/triage`}>
              <span>Triage</span>
              {draftCount ? (
                <span className="margin-note text-ink-draft tabular-nums">{draftCount}</span>
              ) : null}
            </NavLink>
          </li>
          <li>
            <NavLink href={`/${workspace.slug}/health`}>
              <span>Health</span>
            </NavLink>
          </li>
          <li>
            <NavLink href={`/${workspace.slug}/canvas`}>
              <span>Canvas</span>
            </NavLink>
          </li>
        </ul>

        <div>
          <p className="margin-note text-ink-soft mb-1.5 pl-2.5">Projects</p>
          <ul>
            {(projects ?? []).map((p) => (
              <li key={p.slug}>
                <NavLink href={`/${workspace.slug}/${p.slug}`}>
                  <span className="truncate">{p.name}</span>
                </NavLink>
              </li>
            ))}
            {(projects ?? []).length === 0 ? (
              <li className="pl-2.5 text-sm text-ink-soft">None yet</li>
            ) : null}
            <li>
              <NavLink href={`/${workspace.slug}/settings/projects`}>
                <span className="truncate text-ink-soft">+ New project</span>
              </NavLink>
            </li>
          </ul>
        </div>

        {(workspaces ?? []).length > 1 ? (
          <div>
            <p className="margin-note text-ink-soft mb-1.5 pl-2.5">Workspaces</p>
            <ul>
              {(workspaces ?? []).map((w) => (
                <li key={w.slug}>
                  <Link
                    href={`/${w.slug}`}
                    prefetch={false}
                    className={`block truncate border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-sm transition-colors hover:text-ink ${
                      w.slug === workspace.slug ? "text-ink" : "text-ink-soft"
                    }`}
                  >
                    {w.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </nav>

      <div className="mt-auto space-y-0.5 border-t border-paper-line pt-3">
        <ThemeToggle />
        <LocaleToggle />
        <NavLink href={`/${workspace.slug}/settings/tokens`} match={`/${workspace.slug}/settings`}>
          <span>Settings</span>
        </NavLink>
        <form action={signOut}>
          <button
            type="submit"
            className="w-full border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-left text-sm text-ink-soft transition-colors hover:border-paper-line hover:text-ink"
          >
            Sign out
          </button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      {/* Narrow screens: the binding folds into a header strip. */}
      <details className="group border-b border-paper-line bg-paper-edge lg:hidden">
        <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span className="flex items-baseline gap-2">
            <span className="font-display text-xl leading-none">dex</span>
            <span className="margin-note text-ink-soft truncate">{workspace.name}</span>
          </span>
          <span className="margin-note flex items-center gap-1.5 text-ink-soft">
            Sections
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ›
            </span>
          </span>
        </summary>
        <div className="px-4 pb-4">{spine}</div>
      </details>

      <aside className="hidden shrink-0 flex-col border-r border-paper-line bg-paper-edge px-4 py-5 lg:flex lg:w-60">
        <div className="mb-7 pl-2.5">
          <Link href={`/${workspace.slug}`} prefetch={false} className="inline-block">
            <span className="font-display text-3xl leading-none tracking-tight">dex</span>
          </Link>
          <p className="margin-note text-ink-soft mt-1.5 truncate">{workspace.name}</p>
        </div>
        {spine}
      </aside>

      <main className="min-w-0 flex-1">{children}</main>

      {/* Omnipresent capture (⌘J or the floating button) — DESIGN §6.4. */}
      <QuickAdd wsSlug={workspace.slug} projects={projects ?? []} />
      {/* ⌘K: find anything, including by evidence ref ("PR #470") — DESIGN §8. */}
      <CommandPalette
        ws={workspace.slug}
        commands={[
          { label: "Go to Triage", href: `/${workspace.slug}/triage` },
          { label: "Open Health", href: `/${workspace.slug}/health` },
          { label: "Open Canvas", href: `/${workspace.slug}/canvas` },
          { label: "Settings · tokens", href: `/${workspace.slug}/settings/tokens` },
          { label: "Settings · members", href: `/${workspace.slug}/settings/members` },
          { label: "Settings · share links", href: `/${workspace.slug}/settings/shares` },
          ...(projects ?? []).map((p) => ({
            label: `Go to ${p.name}`,
            href: `/${workspace.slug}/${p.slug}`,
          })),
        ]}
      />
    </div>
  );
}
