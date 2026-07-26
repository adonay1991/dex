import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import type { Messages } from "../i18n";
import { emitJsonOk, formatTable, paintStatus, relativeAge } from "../output";

export const LS_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  status: { type: "string" },
  type: { type: "string" },
  limit: { type: "string" },
  query: { type: "string", alias: "q" },
} as const satisfies FlagDefs;

function parseLimit(t: Messages, raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value <= 0) {
    throw usageError(t.ls.limitNotPositive(raw));
  }
  return value;
}

export async function runLs(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, LS_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "ls");
  if (positionals.length > 0) {
    throw usageError(ctx.t.ls.takesNoArguments(positionals[0] as string));
  }

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const decisions = await client.listDecisions({
    workspace: context.workspace,
    project: context.project,
    status: flagString(values, "status"),
    type: flagString(values, "type"),
    q: flagString(values, "query"),
    limit: parseLimit(ctx.t, flagString(values, "limit")),
  });

  if (ctx.json) {
    emitJsonOk(ctx, { workspace: context.workspace, project: context.project ?? null, decisions });
    return EXIT.OK;
  }

  if (decisions.length === 0) {
    ctx.out(ctx.t.ls.empty);
    return EXIT.OK;
  }

  // The cells stay as they are — status and type are enum values, not words — but the
  // headers above them are read, so they are translated.
  const rows = decisions.map((decision) => [
    decision.ref,
    decision.status,
    decision.decisionType ?? "",
    decision.title,
    relativeAge(decision.updatedAt, Date.now(), ctx.t),
  ]);
  const lines = formatTable(
    [
      { header: ctx.t.table.ref },
      { header: ctx.t.table.status },
      { header: ctx.t.table.type },
      { header: ctx.t.table.title, max: 72 },
      { header: ctx.t.table.age },
    ],
    rows,
    (cell, column) => (column === 1 ? paintStatus(ctx.color, cell) : cell),
  );
  for (const line of lines) ctx.out(line);
  return EXIT.OK;
}
