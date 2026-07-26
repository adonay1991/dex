// The archive speaks two languages. The locale lives in the URL (/es/…, /en/…) so a link
// pasted in a chat opens in the language it was shared in, and so each language is a page
// of its own rather than a per-browser preference nobody else can see.
//
// Keys are English, always — they are code. Only the values are translated.

export const LOCALES = ["es", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** Spanish first: this is the language the archive is kept in day to day. */
export const DEFAULT_LOCALE: Locale = "es";

export function isLocale(value: string | undefined): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Paths that belong to machines, not readers: never prefixed, never redirected. */
export const UNLOCALIZED_PREFIXES = ["/api", "/auth", "/d", "/_next", "/favicon.ico"] as const;

export function isUnlocalized(pathname: string): boolean {
  return UNLOCALIZED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** The locale a path is already carrying, or null when it carries none. */
export function localeOf(pathname: string): Locale | null {
  const first = pathname.split("/")[1];
  return isLocale(first) ? first : null;
}

/** `/es/atlax/health` → `/atlax/health`. Leaves an unprefixed path untouched. */
export function stripLocale(pathname: string): string {
  const locale = localeOf(pathname);
  if (!locale) return pathname;
  const rest = pathname.slice(locale.length + 1);
  return rest === "" ? "/" : rest;
}

/** `/atlax/health` → `/es/atlax/health`. Never double-prefixes. */
export function withLocale(locale: Locale, pathname: string): string {
  if (isUnlocalized(pathname)) return pathname;
  const bare = stripLocale(pathname);
  return bare === "/" ? `/${locale}` : `/${locale}${bare}`;
}

/** Best match for an Accept-Language header, falling back to the default. */
export function negotiateLocale(header: string | null): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { tag: (tag ?? "").trim().toLowerCase(), q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const base = tag.split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
