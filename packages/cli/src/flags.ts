import { DECISION_TYPES, type DecisionType } from "@dex/core";
import { type FlagDefs, type FlagValues, parseArgs } from "./args";
import type { Ctx } from "./ctx";
import { usageError } from "./errors";
import type { Messages } from "./i18n";

/**
 * Flags every command accepts. `--no-input` is a deliberate no-op: dex never prompts,
 * with or without a TTY, but the contract advertises the flag and an agent passing it
 * must not hit "unknown flag".
 *
 * `--lang` is declared here so every command accepts it, but it is read from raw argv in
 * index.ts: the language has to be settled before the first message can be written, and
 * an unknown command never reaches a command parser at all.
 */
export const COMMON_FLAGS = {
  json: { type: "boolean" },
  help: { type: "boolean", alias: "h" },
  "no-input": { type: "boolean" },
  lang: { type: "string" },
} as const satisfies FlagDefs;

/** Workspace/project selection (overrides `.dex.toml` and config defaults). */
export const CONTEXT_FLAGS = {
  workspace: { type: "string", alias: "W" },
  project: { type: "string", alias: "p" },
} as const satisfies FlagDefs;

export interface ParsedCommand {
  positionals: string[];
  values: FlagValues;
}

export function parseCommandArgs(ctx: Ctx, defs: FlagDefs): ParsedCommand {
  const result = parseArgs(ctx.argv, defs, ctx.t);
  if (!result.ok) throw usageError(result.error);
  return { positionals: result.positionals, values: result.values };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates YYYY-MM-DD and rejects impossible dates (2026-02-31). */
export function requireIsoDate(t: Messages, value: string, flag: string): string {
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    throw usageError(t.flags.expectsDate(flag, value));
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw usageError(t.flags.notARealDate(flag, value));
  }
  return trimmed;
}

/** Backdating contract: a `--date` day is sent as noon UTC (DESIGN §6.1). */
export function dateToOccurredAt(date: string): string {
  return `${date}T12:00:00Z`;
}

export function requireDecisionType(t: Messages, value: string): DecisionType {
  const candidate = value.trim().toLowerCase();
  if ((DECISION_TYPES as readonly string[]).includes(candidate)) return candidate as DecisionType;
  throw usageError(t.flags.unknownDecisionType(value));
}

export function requireInitialStatus(t: Messages, value: string): "draft" | "decided" {
  const candidate = value.trim().toLowerCase();
  if (candidate === "draft" || candidate === "decided") return candidate;
  throw usageError(t.flags.unknownStatus(value));
}
