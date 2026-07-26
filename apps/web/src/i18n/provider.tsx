"use client";

import { createContext, useContext, useMemo } from "react";
import type { Locale } from "./config";
import type { Dictionary } from "./dictionaries/en";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";

// Client components read the dictionary from context instead of taking it through props.
//
// The provider takes the LOCALE and picks the dictionary itself; it deliberately does not
// receive the dictionary from the server. Keys whose value is a function — every sentence
// with a date or a count inside it — cannot cross the server/client boundary: React
// serialises props, and a function is not serialisable ("Functions cannot be passed
// directly to Client Components"). Importing both dictionaries here puts them in the client
// bundle, where the functions are just functions.
//
// The cost is that both languages ship to the browser. For two languages of interface copy
// that is a few kilobytes, and the alternative — placeholder strings substituted at render —
// would cost every interpolated sentence its grammar, which in Spanish is not a detail.

const DICTIONARIES: Record<Locale, Dictionary> = { en, es };

interface I18n {
  locale: Locale;
  dict: Dictionary;
}

// English rather than an empty object, so a component rendered outside the provider (a
// test, a stray portal) shows words instead of blanks.
const I18nContext = createContext<I18n>({ locale: "en", dict: en });

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const value = useMemo(() => ({ locale, dict: DICTIONARIES[locale] }), [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/** The dictionary alone, for the common case. */
export function useDict(): Dictionary {
  return useContext(I18nContext).dict;
}
