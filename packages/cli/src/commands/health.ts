import type { HealthReport, HealthRow } from "@dex/api-client";
import { formatDecisionRef } from "@dex/core";
import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, formatTable, type TableColumn } from "../output";

// `dex health` answers "what do I have to review?" without opening the app — the one
// question worth delegating to an agent, and the reason the report needed an endpoint.

export const HEALTH_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
} as const satisfies FlagDefs;

/**
 * A section is REF + TITLE plus one column that varies with what the section is about
 * (a due date, an age, a note). That last column is dropped when no row fills it, so an
 * empty header never suggests missing data.
 */
function renderSection(
  ctx: Ctx,
  title: string,
  extraHeader: string | null,
  rows: string[][],
): string[] {
  if (rows.length === 0) return [];

  const columns: TableColumn[] = [
    { header: ctx.t.table.ref },
    { header: ctx.t.table.title, max: 64 },
  ];
  const hasExtra = extraHeader !== null && rows.some((row) => (row[2] ?? "") !== "");
  // Capped like the title: a consequence body is a paragraph, and one row of it would
  // push the line past any terminal. `--json` carries the text in full.
  if (hasExtra && extraHeader) columns.push({ header: extraHeader, max: 52 });

  return [
    ctx.t.health.section(title, rows.length),
    ...formatTable(
      columns,
      rows.map((row) => row.slice(0, columns.length)),
    ),
    "",
  ];
}

/** The report carries numbers, not refs; the canonical formatter builds `DEC-n`. */
function ref(row: HealthRow): string {
  return formatDecisionRef(row.number);
}

function age(ctx: Ctx, row: HealthRow): string {
  return row.ageDays === undefined ? ctx.t.age.unknown : ctx.t.age.days(row.ageDays);
}

/** The six sections in the order the app's /health page shows them. */
export function formatHealth(ctx: Ctx, report: HealthReport): string[] {
  const t = ctx.t.health;
  const lines = [
    ...renderSection(
      ctx,
      t.overdue,
      t.due,
      report.overdue.map((row) => [ref(row), row.title, row.reviewBy ?? ""]),
    ),
    ...renderSection(
      ctx,
      t.challenged,
      ctx.t.table.age,
      report.challenged.map((row) => [ref(row), row.title, age(ctx, row)]),
    ),
    ...renderSection(
      ctx,
      t.consequences,
      t.detail,
      report.consequences.map((row) => [ref(row), row.title, row.detail ?? ""]),
    ),
    ...renderSection(
      ctx,
      t.noEvidence,
      null,
      report.noEvidence.map((row) => [ref(row), row.title]),
    ),
    ...renderSection(
      ctx,
      t.staleAgreements,
      ctx.t.table.age,
      report.staleAgreements.map((row) => [ref(row), row.title, age(ctx, row)]),
    ),
    // Both sides in one row: a conflict is not a property of either decision.
    ...renderSection(
      ctx,
      t.conflicts,
      t.detail,
      report.conflicts.map((conflict) => [
        `${ref(conflict.a)} ⇄ ${ref(conflict.b)}`,
        `${conflict.a.title} ⇄ ${conflict.b.title}`,
        conflict.note ?? "",
      ]),
    ),
  ];
  // Sections are separated by a blank line; the trailing one is not a separator.
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

export async function runHealth(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, HEALTH_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "health");
  if (positionals.length > 0) {
    throw usageError(ctx.t.health.takesNoArguments(positionals[0] as string));
  }

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const report = await client.health(context.workspace, context.project);

  if (ctx.json) {
    emitJsonOk(ctx, {
      workspace: context.workspace,
      project: context.project ?? null,
      report,
    });
    return EXIT.OK;
  }

  const lines = formatHealth(ctx, report);
  if (lines.length === 0) {
    ctx.out(ctx.t.health.nothingPending);
    return EXIT.OK;
  }
  for (const line of lines) ctx.out(line);
  return EXIT.OK;
}
