"use client";

import { usePathname } from "next/navigation";
import { Link } from "@/components/link";
import { stripLocale } from "@/i18n/config";

/**
 * A tab on the archive. The open section is lifted onto paper and marked with an ink
 * rule; everything else stays sunk in the binding — position is stated by form and by
 * `aria-current`, never by colour alone.
 *
 * `spine` is the left binding of the workspace shell, `tab` the divider row inside a
 * section (settings).
 */
export function NavLink({
  href,
  children,
  variant = "spine",
  match,
}: {
  href: string;
  children: React.ReactNode;
  variant?: "spine" | "tab";
  /** Prefix that marks this link current, when it differs from where it points
   *  (settings has no index page, so the tab points at the first section). */
  match?: string;
}) {
  // `href` and `match` are written without a locale — the one in the URL is added by
  // `Link` — so the comparison has to happen on the bare path, not on what the browser shows.
  const pathname = stripLocale(usePathname() ?? "");
  const base = match ?? href;
  const active = pathname === base || pathname.startsWith(`${base}/`);

  const spine = active
    ? "border-stamp bg-paper font-medium text-ink"
    : "border-transparent text-ink-soft hover:border-paper-line hover:text-ink";
  const tab = active
    ? "border-stamp font-medium text-ink"
    : "border-transparent text-ink-soft hover:border-paper-line hover:text-ink";

  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={
        variant === "spine"
          ? `flex items-center justify-between gap-2 border-l-2 py-1.5 pr-2 pl-2.5 text-sm transition-colors ${spine}`
          : `-mb-px border-b-2 pb-2 text-sm transition-colors ${tab}`
      }
    >
      {children}
    </Link>
  );
}
