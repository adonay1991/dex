"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { DEFAULT_LOCALE, type Locale, localeOf, withLocale } from "@/i18n/config";

// Every in-app href is written without a locale — `/atlax/health`, `decisionPath(...)` —
// and gains the current one here. Doing it in one place is what keeps the locale out of a
// hundred call sites, and out of @dex/core, which the CLI shares and where a web URL prefix
// has no business being.
//
// It reads the locale from the pathname rather than from a prop so it works unchanged
// inside Server Components, which cannot use hooks themselves but can render this.

export function Link({
  href,
  ...rest
}: Omit<React.ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  const pathname = usePathname();
  const locale: Locale = localeOf(pathname ?? "") ?? DEFAULT_LOCALE;
  // External links and anchors are none of our business.
  const localized = href.startsWith("/") ? withLocale(locale, href) : href;
  return <NextLink href={localized} {...rest} />;
}
