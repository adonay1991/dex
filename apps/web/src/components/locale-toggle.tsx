"use client";

import { usePathname, useRouter } from "next/navigation";
import { DEFAULT_LOCALE, localeOf, withLocale } from "@/i18n/config";
import { useDict } from "@/i18n/provider";

/**
 * The same page in the other language, at its own address. It navigates rather than
 * swapping strings in place, because the locale is part of the URL: what you are reading
 * has to be what you can paste to someone else.
 */
export function LocaleToggle({ className = "" }: { className?: string }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const dict = useDict();
  const current = localeOf(pathname) ?? DEFAULT_LOCALE;
  const other = current === "es" ? "en" : "es";

  return (
    <button
      type="button"
      onClick={() => router.push(withLocale(other, pathname))}
      title={dict.common.language}
      lang={other}
      className={`flex w-full items-center gap-2 border-l-2 border-transparent py-1.5 pr-2 pl-2.5 text-left text-sm text-ink-soft transition-colors hover:border-paper-line hover:text-ink ${className}`}
    >
      <span aria-hidden="true" className="font-mono text-docket">
        {other.toUpperCase()}
      </span>
      <span>{other === "es" ? dict.common.spanish : dict.common.english}</span>
    </button>
  );
}
