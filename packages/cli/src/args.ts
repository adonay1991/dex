import type { Messages } from "./i18n/en";
import { messages as enMessages } from "./i18n/en";

// Hand-rolled flag parser (no dependencies by contract). Supports `--flag value`,
// `--flag=value`, short aliases (`-p value`, `-p=value`), repeatable flags, `--` as a
// positional terminator and `-` as a literal positional/value (stdin marker).

export interface FlagDef {
  readonly type: "boolean" | "string";
  /** Single-character alias, case-sensitive (`-W` and `-w` are different flags). */
  readonly alias?: string;
  /** When true the flag accumulates into an array instead of last-wins. */
  readonly multiple?: boolean;
}

export type FlagDefs = Readonly<Record<string, FlagDef>>;
export type FlagValue = boolean | string | string[];
export type FlagValues = Readonly<Record<string, FlagValue | undefined>>;

export type ParseResult =
  | { readonly ok: true; readonly positionals: string[]; readonly values: FlagValues }
  | { readonly ok: false; readonly error: string };

const NEGATIVE_NUMBER_RE = /^-\d/;

/**
 * `t` is the language this run answers in. It defaults to English because the parser is
 * also exercised on its own (unit tests, and any caller with no ctx in hand); every real
 * invocation goes through `parseCommandArgs`, which passes the ctx dictionary.
 */
export function parseArgs(
  argv: readonly string[],
  defs: FlagDefs,
  t: Messages = enMessages,
): ParseResult {
  const aliases = new Map<string, string>();
  for (const [name, def] of Object.entries(defs)) {
    if (def.alias) aliases.set(def.alias, name);
  }

  const values: Record<string, FlagValue> = {};
  const positionals: string[] = [];
  let positionalsOnly = false;
  let index = 0;

  while (index < argv.length) {
    const token = argv[index] as string;
    index += 1;

    if (positionalsOnly || token === "-" || !token.startsWith("-")) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      positionalsOnly = true;
      continue;
    }

    const long = token.startsWith("--");
    const raw = long ? token.slice(2) : token.slice(1);
    const eq = raw.indexOf("=");
    const key = eq >= 0 ? raw.slice(0, eq) : raw;
    const inline = eq >= 0 ? raw.slice(eq + 1) : undefined;
    const display = `${long ? "--" : "-"}${key}`;
    const name = long ? key : (aliases.get(key) ?? key);
    const def = defs[name];

    if (!def) return { ok: false, error: t.args.unknownFlag(display) };

    if (def.type === "boolean") {
      if (inline === undefined) {
        values[name] = true;
      } else if (inline === "true" || inline === "false") {
        values[name] = inline === "true";
      } else {
        return { ok: false, error: t.args.noValueAllowed(display) };
      }
      continue;
    }

    let value = inline;
    if (value === undefined) {
      const next = argv[index];
      const consumable =
        next !== undefined &&
        (next === "-" || !next.startsWith("-") || NEGATIVE_NUMBER_RE.test(next));
      if (!consumable) return { ok: false, error: t.args.valueRequired(display) };
      value = next as string;
      index += 1;
    }

    if (def.multiple) {
      const current = values[name];
      values[name] = Array.isArray(current) ? [...current, value] : [value];
    } else {
      values[name] = value;
    }
  }

  return { ok: true, positionals, values };
}

/** Last value of a string flag (arrays collapse to their last element). */
export function flagString(values: FlagValues, name: string): string | undefined {
  const value = values[name];
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.at(-1);
  return undefined;
}

export function flagList(values: FlagValues, name: string): string[] {
  const value = values[name];
  if (Array.isArray(value)) return [...value];
  if (typeof value === "string") return [value];
  return [];
}

export function flagBool(values: FlagValues, name: string): boolean {
  return values[name] === true;
}

/** True when the flag appeared at all (a `--flag=false` boolean still counts). */
export function flagPresent(values: FlagValues, name: string): boolean {
  return values[name] !== undefined;
}
