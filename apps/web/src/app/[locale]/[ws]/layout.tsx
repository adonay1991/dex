import { notFound, redirect } from "next/navigation";
import { signOut } from "@/app/[locale]/login/actions";
import { CommandPalette } from "@/components/command-palette";
import { Link } from "@/components/link";
import { LocaleToggle } from "@/components/locale-toggle";
import { NavLink } from "@/components/nav-link";
import { QuickAdd } from "@/components/quick-add";
import { ThemeToggle } from "@/components/theme-toggle";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { createClient } from "@/lib/supabase/server";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const { common, shell } = await getDictionary(locale);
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

  // The spine of the archive: sections, then the archives themselves, then the projects
  // the current one is divided into — containers before their contents. Rendered twice —
  // as a fold-out on narrow screens and as a fixed binding from `lg` up — because a
  // closed <details> cannot be forced open with CSS reliably across engines.
  const spine = (
    <div className="flex flex-1 flex-col gap-7">
      <nav aria-label={shell.nav.archiveLabel} className="space-y-6">
        <ul>
          <li>
            <NavLink href={`/${workspace.slug}/triage`}>
              <span>{shell.nav.triage}</span>
              {draftCount ? (
                <span className="margin-note text-ink-draft tabular-nums">{draftCount}</span>
              ) : null}
            </NavLink>
          </li>
          <li>
            <NavLink href={`/${workspace.slug}/health`}>
              <span>{shell.nav.health}</span>
            </NavLink>
          </li>
          <li>
            <NavLink href={`/${workspace.slug}/canvas`}>
              <span>{shell.nav.canvas}</span>
            </NavLink>
          </li>
        </ul>

        {/* El espacio de trabajo va antes que los proyectos porque los contiene: es donde
            viven la pertenencia, la serie DEC-N y la gobernanza que los proyectos heredan.
            Leerlo debajo invertía esa jerarquía y sugería que un proyecto puede existir
            por su cuenta.

            Siempre visible. Antes se ocultaba con un solo espacio de trabajo, y entonces
            no había ninguna forma de abrir el segundo: /new solo se alcanzaba escribiendo
            la dirección a mano, porque la portada redirige a quien ya tiene uno. Una
            puerta que solo se abre desde fuera no es una puerta. */}
        <div>
          <p className="margin-note text-ink-soft mb-1.5 pl-2.5">{shell.nav.workspaces}</p>
          <ul>
            {/* Con uno solo, listarlo sería repetir el nombre que ya encabeza la barra. */}
            {(workspaces ?? []).length > 1
              ? (workspaces ?? []).map((w) => (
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
                ))
              : null}
            <li>
              <NavLink href="/new">
                <span className="truncate text-ink-soft">{shell.nav.newWorkspace}</span>
              </NavLink>
            </li>
          </ul>
        </div>

        <div>
          <p className="margin-note text-ink-soft mb-1.5 pl-2.5">{shell.nav.projects}</p>
          <ul>
            {(projects ?? []).map((p) => (
              <li key={p.slug}>
                <NavLink href={`/${workspace.slug}/${p.slug}`}>
                  <span className="truncate">{p.name}</span>
                </NavLink>
              </li>
            ))}
            {(projects ?? []).length === 0 ? (
              <li className="pl-2.5 text-sm text-ink-soft">{shell.nav.noProjects}</li>
            ) : null}
            <li>
              <NavLink href={`/${workspace.slug}/settings/projects`}>
                <span className="truncate text-ink-soft">{shell.nav.newProject}</span>
              </NavLink>
            </li>
          </ul>
        </div>
      </nav>

      <div className="mt-auto space-y-0.5 border-t border-paper-line pt-3">
        <ThemeToggle />
        <LocaleToggle />
        <NavLink href={`/${workspace.slug}/settings/tokens`} match={`/${workspace.slug}/settings`}>
          <span>{common.settings}</span>
        </NavLink>
        <form action={signOut}>
          <button
            type="submit"
            className="w-full border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-left text-sm text-ink-soft transition-colors hover:border-paper-line hover:text-ink"
          >
            {common.signOut}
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
            {shell.nav.sections}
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
          { label: shell.palette.goToTriage, href: `/${workspace.slug}/triage` },
          { label: shell.palette.openHealth, href: `/${workspace.slug}/health` },
          { label: shell.palette.openCanvas, href: `/${workspace.slug}/canvas` },
          { label: shell.palette.settingsTokens, href: `/${workspace.slug}/settings/tokens` },
          { label: shell.palette.settingsMembers, href: `/${workspace.slug}/settings/members` },
          { label: shell.palette.settingsShares, href: `/${workspace.slug}/settings/shares` },
          ...(projects ?? []).map((p) => ({
            label: shell.palette.goToProject(p.name),
            href: `/${workspace.slug}/${p.slug}`,
          })),
        ]}
      />
    </div>
  );
}
