import type { FetchLike } from "@dex/api-client";
import type { Env } from "./config";
import { type CliLocale, detectLocale, dictionary, type Messages } from "./i18n";

/**
 * Everything a command touches from the outside world. Injectable on purpose: tests
 * drive commands with a fake `fetch`, a temp `XDG_CONFIG_HOME` and captured writers.
 */
export interface Ctx {
  /** Arguments after the command word. */
  argv: string[];
  cwd: string;
  env: Env;
  /** `--json` was requested (pre-scanned so error envelopes are consistent). */
  json: boolean;
  color: boolean;
  /** Language of this run, resolved from `--lang` / DEX_LANG / LC_ALL / LC_MESSAGES / LANG. */
  locale: CliLocale;
  /**
   * The words for `locale`. Carried on the ctx rather than in a module-level "current
   * language" so two runs in the same process (the tests) can never leak into each other.
   */
  t: Messages;
  out: (line: string) => void;
  err: (line: string) => void;
  /** Injected transport; `undefined` means the global fetch. */
  fetchImpl?: FetchLike;
  /** stdin is a TTY — used to refuse `--excerpt -` with nothing piped in. */
  stdinIsTty: boolean;
  readStdin: () => Promise<string>;
}

export interface CreateCtxInput extends Partial<Ctx> {
  argv: string[];
}

export function createCtx(input: CreateCtxInput): Ctx {
  const env = input.env ?? process.env;
  const locale = input.locale ?? detectLocale(env);
  return {
    argv: input.argv,
    cwd: input.cwd ?? process.cwd(),
    env,
    json: input.json ?? false,
    color: input.color ?? false,
    locale,
    t: input.t ?? dictionary(locale),
    out: input.out ?? ((line: string) => console.log(line)),
    err: input.err ?? ((line: string) => console.error(line)),
    fetchImpl: input.fetchImpl,
    stdinIsTty: input.stdinIsTty ?? process.stdin.isTTY === true,
    readStdin: input.readStdin ?? (() => Bun.stdin.text()),
  };
}
