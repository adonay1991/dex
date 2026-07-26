import { NavLink } from "@/components/nav-link";

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ws: string }>;
}) {
  const { ws } = await params;

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 pb-28 sm:px-8">
      <header>
        <p className="margin-note text-ink-soft">Workspace</p>
        <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">Settings</h1>
      </header>

      <nav
        aria-label="Settings"
        className="mt-6 flex gap-6 overflow-x-auto border-b border-paper-line"
      >
        <NavLink href={`/${ws}/settings/projects`} variant="tab">
          Projects
        </NavLink>
        <NavLink href={`/${ws}/settings/tokens`} variant="tab">
          API tokens
        </NavLink>
        <NavLink href={`/${ws}/settings/members`} variant="tab">
          Members
        </NavLink>
        <NavLink href={`/${ws}/settings/shares`} variant="tab">
          Share links
        </NavLink>
      </nav>

      <div className="mt-8">{children}</div>
    </div>
  );
}
