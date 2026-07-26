import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";
import type { Dictionary } from "./dictionaries/en";
import { getDictionary } from "./get-dictionary";

// A Server Action has no `params`: it is a POST, not a page, so it cannot be told the
// locale the way a route can. The proxy already writes the language being read into the
// `dex-locale` cookie on every request, so that cookie is the reliable source here.
//
// This exists instead of a hidden <input name="locale"> in every form: a hidden field is a
// discipline, and the one form that forgets it answers in the wrong language without ever
// saying so — the same silent-fallback failure this codebase has been paying for all day.

const LOCALE_COOKIE = "dex-locale";

export async function getRequestLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** The dictionary for the language this request is being read in. */
export async function getRequestDictionary(): Promise<Dictionary> {
  return getDictionary(await getRequestLocale());
}
