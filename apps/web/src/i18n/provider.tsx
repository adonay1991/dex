"use client";

import { createContext, useContext } from "react";
import type { Locale } from "./config";
import type { Dictionary } from "./dictionaries/en";
import { en } from "./dictionaries/en";

// Client components get the dictionary from context instead of threading it through every
// prop. The default is English rather than an empty object so a component rendered outside
// the provider (a test, a stray portal) shows words instead of blanks.

interface I18n {
  locale: Locale;
  dict: Dictionary;
}

const I18nContext = createContext<I18n>({ locale: "en", dict: en });

export function I18nProvider({ locale, dict, children }: I18n & { children: React.ReactNode }) {
  return <I18nContext.Provider value={{ locale, dict }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/** The dictionary alone, for the common case. */
export function useDict(): Dictionary {
  return useContext(I18nContext).dict;
}
