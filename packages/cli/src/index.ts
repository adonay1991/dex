#!/usr/bin/env bun
// dex — decision log CLI (DESIGN §6.1). Interface for humans AND agents: every command
// speaks `--json` with a versioned envelope, never prompts, and exits with stable codes.

import { ADD_FLAG_TOKENS, runAdd } from "./commands/add";
import { runLogin, runLogout, runUse, runWhoami } from "./commands/auth";
import { runConsequence, runEvent, runReaffirm } from "./commands/event";
import { runExport } from "./commands/export";
import { runHealth } from "./commands/health";
import { runId } from "./commands/id";
import { runLink } from "./commands/link";
import { runLs } from "./commands/ls";
import { runOpen } from "./commands/open";
import { runSearch } from "./commands/search";
import { runShow } from "./commands/show";
import { runSupersede } from "./commands/supersede";
import { runUnit } from "./commands/unit";
import { type Ctx, createCtx } from "./ctx";
import { EXIT, type ExitCode, toCliError } from "./errors";
import { commandHelp, emitHelp } from "./help";
import { CLI_LOCALES, detectLocale, isCliLocale, scanLangFlag } from "./i18n";
import { colorsEnabled, emitJsonError, emitJsonOk } from "./output";
import { VERSION } from "./version";

type CommandRunner = (ctx: Ctx) => Promise<number>;

const COMMANDS: Record<string, CommandRunner> = {
  add: runAdd,
  ls: runLs,
  search: runSearch,
  show: runShow,
  id: runId,
  open: runOpen,
  event: runEvent,
  consequence: runConsequence,
  reaffirm: runReaffirm,
  link: runLink,
  supersede: runSupersede,
  unit: runUnit,
  health: runHealth,
  export: runExport,
  login: runLogin,
  logout: runLogout,
  whoami: runWhoami,
  use: runUse,
};

export const COMMAND_NAMES = Object.keys(COMMANDS);

/**
 * `dex "<title>"` is the default command, but a bare unknown word must NOT become a
 * decision: a title is either a phrase (contains whitespace) or comes with add flags.
 * Anything else is treated as a mistyped command (exit 2).
 */
export function looksLikeTitle(first: string, rest: readonly string[]): boolean {
  if (first.startsWith("-")) return false;
  if (/\s/.test(first.trim())) return true;
  return rest.some((token) => ADD_FLAG_TOKENS.includes(token.split("=")[0] ?? token));
}

function suggestCommand(input: string): string | null {
  const candidates = COMMAND_NAMES.filter(
    (name) => name.startsWith(input.slice(0, 2)) || input.startsWith(name.slice(0, 2)),
  );
  return candidates[0] ?? null;
}

export interface RunOverrides extends Partial<Omit<Ctx, "argv">> {
  stdoutIsTty?: boolean;
}

/** Entry point, exported so tests can drive it with injected io and transport. */
export async function run(
  argv: readonly string[],
  overrides: RunOverrides = {},
): Promise<ExitCode> {
  const args = [...argv];
  const env = overrides.env ?? process.env;
  const json = overrides.json ?? args.includes("--json");
  const stdoutIsTty = overrides.stdoutIsTty ?? process.stdout.isTTY === true;
  // Language before anything else: the very first message this run can write — an unknown
  // command, a bad flag — has to already be in the right one.
  const langFlag = scanLangFlag(args);
  const locale = overrides.locale ?? detectLocale(env, langFlag);
  const ctx = createCtx({
    ...overrides,
    argv: args.slice(1),
    env,
    json,
    locale,
    color: overrides.color ?? (!json && colorsEnabled(env, stdoutIsTty)),
  });

  // An unrecognised --lang is a usage error, not a silent fall back to English: the point
  // of passing it is to be sure which language you get.
  if (langFlag !== undefined && !isCliLocale(langFlag)) {
    const message = ctx.t.flags.unknownLang(langFlag, CLI_LOCALES);
    if (json) emitJsonError(ctx, "usage", message);
    else ctx.err(`error: ${message}`);
    return EXIT.USAGE;
  }

  const first = args[0];

  if (first === undefined) return emitHelp(ctx);

  if (first === "--version" || first === "-v") {
    if (json) emitJsonOk(ctx, { version: VERSION });
    else ctx.out(VERSION);
    return EXIT.OK;
  }

  if (first === "--help" || first === "-h" || first === "help") {
    const topic = args[1];
    if (topic && !commandHelp(ctx.t, topic)) {
      const message = ctx.t.dispatch.noHelpTopic(topic);
      if (json) emitJsonError(ctx, "usage", message);
      else ctx.err(`error: ${message}`);
      return EXIT.USAGE;
    }
    return emitHelp(ctx, topic);
  }

  let command = COMMANDS[first];
  if (!command) {
    if (looksLikeTitle(first, args.slice(1))) {
      command = runAdd;
      ctx.argv = args; // the title is the first positional of `add`
    } else {
      const t = ctx.t;
      const suggestion = suggestCommand(first);
      const hint = first.startsWith("-")
        ? t.dispatch.unknownFlag(first)
        : suggestion
          ? t.dispatch.unknownCommandDidYouMean(first, suggestion)
          : t.dispatch.unknownCommand(first);
      // `dex --json ls` is a common reflex: point at the fix instead of the flag list.
      const misplaced = args.find((token) => !token.startsWith("-") && token in COMMANDS);
      const detail = first.startsWith("-")
        ? misplaced
          ? t.dispatch.flagsGoAfterCommand(misplaced, first)
          : t.dispatch.flagsGoAfterCommandOrTitle
        : t.dispatch.quoteTheTitle;
      if (json) emitJsonError(ctx, "usage", `${hint} — ${detail}`);
      else {
        ctx.err(`error: ${hint}`);
        ctx.err(detail);
      }
      return EXIT.USAGE;
    }
  }

  try {
    return (await command(ctx)) as ExitCode;
  } catch (error) {
    const cliError = toCliError(error);
    if (json) {
      emitJsonError(ctx, cliError.code, cliError.message, cliError.extra);
    } else if (cliError.code === "duplicate_suspected") {
      // Not a crash: it is the dedupe answer, printed verbatim for the human/agent.
      for (const line of cliError.message.split("\n")) ctx.err(line);
    } else {
      ctx.err(`error: ${cliError.message}`);
      if (cliError.exitCode === EXIT.USAGE) ctx.err(ctx.t.dispatch.usageHint);
    }
    return cliError.exitCode;
  }
}

if (import.meta.main) {
  process.exitCode = await run(Bun.argv.slice(2));
}
