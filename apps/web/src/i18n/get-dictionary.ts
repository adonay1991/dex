import "server-only";
import type { Locale } from "./config";
import type { Dictionary } from "./dictionaries/en";

// Dictionaries are loaded per request on the server and handed to the tree. Both are small
// enough to import statically; the indirection exists so a third language is one line here
// rather than a search across the app.

const dictionaries = {
  en: () => import("./dictionaries/en").then((m) => m.en as Dictionary),
  es: () => import("./dictionaries/es").then((m) => m.es),
} satisfies Record<Locale, () => Promise<Dictionary>>;

export async function getDictionary(locale: Locale): Promise<Dictionary> {
  return dictionaries[locale]();
}
