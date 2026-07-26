import { DECISION_TYPES, type DecisionType } from "@dex/core";
import { type FlagDefs, type FlagValues, parseArgs } from "./args";
import type { Ctx } from "./ctx";
import { usageError } from "./errors";

/**
 * Flags every command accepts. `--no-input` is a deliberate no-op: dex never prompts,
 * with or without a TTY, but the contract advertises the flag and an agent passing it
 * must not hit "unknown flag".
 */
export const COMMON_FLAGS = {
  json: { type: "boolean" },
  help: { type: "boolean", alias: "h" },
  "no-input": { type: "boolean" },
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
  const result = parseArgs(ctx.argv, defs);
  if (!result.ok) throw usageError(result.error);
  return { positionals: result.positionals, values: result.values };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates YYYY-MM-DD and rejects impossible dates (2026-02-31). */
export function requireIsoDate(value: string, flag: string): string {
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    throw usageError(`${flag} expects a YYYY-MM-DD date, got "${value}"`);
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw usageError(`${flag}: "${value}" is not a real date`);
  }
  return trimmed;
}

/** Backdating contract: a `--date` day is sent as noon UTC (DESIGN §6.1). */
export function dateToOccurredAt(date: string): string {
  return `${date}T12:00:00Z`;
}

export function requireDecisionType(value: string): DecisionType {
  const candidate = value.trim().toLowerCase();
  if ((DECISION_TYPES as readonly string[]).includes(candidate)) return candidate as DecisionType;
  throw usageError(
    `unknown decision type "${value}" — expected one of: ${DECISION_TYPES.join(", ")}`,
  );
}

export function requireInitialStatus(value: string): "draft" | "decided" {
  const candidate = value.trim().toLowerCase();
  if (candidate === "draft" || candidate === "decided") return candidate;
  throw usageError(`--status expects draft or decided, got "${value}"`);
}
