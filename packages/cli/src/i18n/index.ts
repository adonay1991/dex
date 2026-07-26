import type { Env } from "../config";
import { messages as en } from "./en";
import { messages as es } from "./es";

export type { Messages } from "./en";

// The CLI has no URL to read a locale from, so it asks the terminal the same way every
// other unix tool does: the locale environment. English is the fallback, not Spanish —
// an unset or C locale is a machine (CI, a cron, an agent), and a machine gets the
// language the contract is written in.
//
// Order, most explicit first:
//   --lang <en|es>   this run only
//   DEX_LANG         this shell, dex only
//   LC_ALL           the POSIX override
//   LC_MESSAGES      the POSIX category for program messages, which is exactly this
//   LANG             the POSIX default
//   en               anything unrecognised, including C/POSIX
//
// What is NOT localized by any of these: the `--json` envelope's `schema_version`, its
// `ok` flag, the error `code`, and the exit codes. Those are the machine contract; the
// prose next to them is for whoever reads it.

export const CLI_LOCALES = ["en", "es"] as const;
export type CliLocale = (typeof CLI_LOCALES)[number];

export const DEFAULT_CLI_LOCALE: CliLocale = "en";

const DICTIONARIES = { en, es } satisfies Record<CliLocale, unknown>;

export function isCliLocale(value: string | undefined): value is CliLocale {
  return typeof value === "string" && (CLI_LOCALES as readonly string[]).includes(value);
}

/** `es_ES.UTF-8`, `es-ES`, `ES` → `es`. Returns null when nothing recognisable is there. */
function baseLanguage(value: string | undefined): CliLocale | null {
  if (!value) return null;
  const tag = value.trim().toLowerCase().split(".")[0]?.replace("_", "-") ?? "";
  const base = tag.split("-")[0];
  return isCliLocale(base) ? base : null;
}

export function detectLocale(env: Env, explicit?: string): CliLocale {
  if (explicit !== undefined && isCliLocale(explicit)) return explicit;
  // An invalid --lang is a usage error raised by the caller, and it falls through to the
  // environment rather than to English: the complaint about `--lang fr` should still be
  // written in the language this shell reads.
  return (
    baseLanguage(env.DEX_LANG) ??
    baseLanguage(env.LC_ALL) ??
    baseLanguage(env.LC_MESSAGES) ??
    baseLanguage(env.LANG) ??
    DEFAULT_CLI_LOCALE
  );
}

export function dictionary(locale: CliLocale) {
  return DICTIONARIES[locale];
}

/**
 * Reads `--lang` out of raw argv before the command is known, the same pre-scan `--json`
 * gets: the language has to be settled before the first error message can be written.
 * Returns the raw value so an invalid one can still be reported as a usage error.
 */
export function scanLangFlag(argv: readonly string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--lang") return argv[index + 1];
    if (token?.startsWith("--lang=")) return token.slice("--lang=".length);
  }
  return undefined;
}
