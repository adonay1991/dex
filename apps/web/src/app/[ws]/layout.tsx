import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { CommandPalette } from "@/components/command-palette";
import { QuickAdd } from "@/components/quick-add";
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

  return (
    <div className="flex min-h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r border-neutral-800 p-4">
        <div className="mb-6">
          <Link href={`/${workspace.slug}`} className="font-mono text-lg font-bold">
            dex
          </Link>
          <p className="mt-0.5 truncate text-xs text-neutral-500">{workspace.name}</p>
        </div>

        <nav className="flex-1 space-y-6 text-sm">
          <ul className="space-y-1">
            <li>
              <Link
                href={`/${workspace.slug}/triage`}
                prefetch={false}
                className="flex items-center justify-between rounded px-2 py-1 text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100"
              >
                <span>Triage</span>
                {draftCount ? (
                  <span className="rounded bg-neutral-800 px-1.5 text-[11px] tabular-nums text-neutral-300">
                    {draftCount}
                  </span>
                ) : null}
              </Link>
            </li>
            <li>
              <Link
                href={`/${workspace.slug}/health`}
                prefetch={false}
                className="block rounded px-2 py-1 text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100"
              >
                Health
              </Link>
            </li>
          </ul>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Projects
            </p>
            <ul className="space-y-1">
              {(projects ?? []).map((p) => (
                <li key={p.slug}>
                  <Link
                    href={`/${workspace.slug}/${p.slug}`}
                    prefetch={false}
                    className="block truncate rounded px-2 py-1 text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100"
                  >
                    {p.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {(workspaces ?? []).length > 1 ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Workspaces
              </p>
              <ul className="space-y-1">
                {(workspaces ?? []).map((w) => (
                  <li key={w.slug}>
                    <Link
                      href={`/${w.slug}`}
                      prefetch={false}
                      className={`block truncate rounded px-2 py-1 hover:bg-neutral-900 ${
                        w.slug === workspace.slug ? "text-neutral-100" : "text-neutral-400"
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

        <div className="space-y-2 border-t border-neutral-800 pt-3 text-sm">
          <Link
            href={`/${workspace.slug}/settings/tokens`}
            prefetch={false}
            className="block rounded px-2 py-1 text-neutral-400 hover:bg-neutral-900 hover:text-neutral-100"
          >
            Settings
          </Link>
          <form action={signOut}>
            <button
              type="submit"
              className="w-full rounded px-2 py-1 text-left text-neutral-500 hover:bg-neutral-900 hover:text-neutral-300"
            >
              Sign out
            </button>
          </form>
        </div>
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
