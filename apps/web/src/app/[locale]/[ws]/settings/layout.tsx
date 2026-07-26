import { notFound } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const { settings } = await getDictionary(locale);

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 pb-28 sm:px-8">
      <header>
        <p className="margin-note text-ink-soft">{settings.eyebrow}</p>
        <h1 className="mt-1 font-display text-3xl leading-tight tracking-tight">
          {settings.title}
        </h1>
      </header>

      <nav
        aria-label={settings.tabs.label}
        className="mt-6 flex gap-6 overflow-x-auto border-b border-paper-line"
      >
        <NavLink href={`/${ws}/settings/projects`} variant="tab">
          {settings.tabs.projects}
        </NavLink>
        <NavLink href={`/${ws}/settings/tokens`} variant="tab">
          {settings.tabs.tokens}
        </NavLink>
        <NavLink href={`/${ws}/settings/members`} variant="tab">
          {settings.tabs.members}
        </NavLink>
        <NavLink href={`/${ws}/settings/shares`} variant="tab">
          {settings.tabs.shares}
        </NavLink>
      </nav>

      <div className="mt-8">{children}</div>
    </div>
  );
}
