import type { Ctx } from "./ctx";
import { messages as enMessages, type Messages } from "./i18n/en";

// Human output and the programmatic envelope. `--json` prints EXACTLY one line so a
// caller can `JSON.parse` stdout without buffering heuristics. The envelope itself is
// never translated: `schema_version`, `ok` and the error `code` are the machine contract,
// and only the prose beside them follows the language.

export const SCHEMA_VERSION = 1;

export interface JsonEnvelopeOk {
  schema_version: typeof SCHEMA_VERSION;
  ok: true;
  data: unknown;
}

export interface JsonEnvelopeError {
  schema_version: typeof SCHEMA_VERSION;
  ok: false;
  error: { code: string; message: string } & Record<string, unknown>;
}

export function buildJsonOk(data: unknown): JsonEnvelopeOk {
  return { schema_version: SCHEMA_VERSION, ok: true, data };
}

export function buildJsonError(
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): JsonEnvelopeError {
  return { schema_version: SCHEMA_VERSION, ok: false, error: { code, message, ...extra } };
}

export function emitJsonOk(ctx: Pick<Ctx, "out">, data: unknown): void {
  ctx.out(JSON.stringify(buildJsonOk(data)));
}

export function emitJsonError(
  ctx: Pick<Ctx, "out">,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): void {
  ctx.out(JSON.stringify(buildJsonError(code, message, extra)));
}

// ---- colors -------------------------------------------------------------------

const CODES = {
  reset: "\u001b[0m",
  dim: "\u001b[2m",
  bold: "\u001b[1m",
  red: "\u001b[31m",
  green: "\u001b[32m",
  yellow: "\u001b[33m",
  blue: "\u001b[34m",
  magenta: "\u001b[35m",
  cyan: "\u001b[36m",
} as const;

export type ColorName = Exclude<keyof typeof CODES, "reset">;

export function colorsEnabled(env: Record<string, string | undefined>, isTty: boolean): boolean {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false;
  if (env.DEX_FORCE_COLOR === "1") return true;
  return isTty;
}

export function paint(enabled: boolean, color: ColorName, text: string): string {
  return enabled ? `${CODES[color]}${text}${CODES.reset}` : text;
}

const STATUS_COLORS: Record<string, ColorName> = {
  draft: "dim",
  decided: "green",
  challenged: "yellow",
  superseded: "magenta",
  reverted: "red",
  merged: "dim",
};

/**
 * Status is never color-only: the word is always printed (DESIGN §8). Accepts padded
 * cells (the lookup trims) so tables can colorize after layout.
 */
export function paintStatus(enabled: boolean, status: string): string {
  const color = STATUS_COLORS[status.trim()];
  return color ? paint(enabled, color, status) : status;
}

// ---- text helpers -------------------------------------------------------------

export function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (max <= 1 || flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

/**
 * Compact age suffix used in list views: 3h, 5d, 2mo, 1y. `t` defaults to English so the
 * bucket arithmetic can be tested without a dictionary; `dex ls` passes the run's own.
 */
export function relativeAge(
  iso: string | null | undefined,
  now: number = Date.now(),
  t: Messages = enMessages,
): string {
  if (!iso) return t.age.unknown;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return t.age.unknown;
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) return t.age.now;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t.age.minutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.age.hours(hours);
  const days = Math.floor(hours / 24);
  if (days < 30) return t.age.days(days);
  const months = Math.floor(days / 30);
  if (months < 12) return t.age.months(months);
  return t.age.years(Math.floor(days / 365));
}

export interface TableColumn {
  header: string;
  /** Hard cap; the widest cell wins below it. */
  max?: number;
}

/**
 * Left-aligned columns separated by two spaces; the last column is never padded.
 * `decorate` runs AFTER width computation so ANSI codes can't skew the layout.
 */
export function formatTable(
  columns: TableColumn[],
  rows: string[][],
  decorate?: (cell: string, columnIndex: number) => string,
): string[] {
  const widths = columns.map((column, index) => {
    const longest = rows.reduce(
      (acc, row) => Math.max(acc, (row[index] ?? "").length),
      column.header.length,
    );
    return column.max ? Math.min(longest, column.max) : longest;
  });

  const render = (cells: string[], styled: boolean): string =>
    cells
      .map((cell, index) => {
        const width = widths[index] ?? cell.length;
        const value = truncate(cell, width);
        const padded = index === cells.length - 1 ? value : value.padEnd(width);
        return styled && decorate ? decorate(padded, index) : padded;
      })
      .join("  ")
      .trimEnd();

  return [
    render(
      columns.map((c) => c.header),
      false,
    ),
    ...rows.map((row) =>
      render(
        columns.map((_, index) => row[index] ?? ""),
        true,
      ),
    ),
  ];
}

/** ISO instant → `2026-07-23` for compact timelines. */
export function isoDate(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value.slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}
