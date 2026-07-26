import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, formatTable, paintStatus, relativeAge } from "../output";

export const LS_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  status: { type: "string" },
  type: { type: "string" },
  limit: { type: "string" },
  query: { type: "string", alias: "q" },
} as const satisfies FlagDefs;

function parseLimit(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value <= 0) {
    throw usageError(`--limit expects a positive integer, got "${raw}"`);
  }
  return value;
}

export async function runLs(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, LS_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "ls");
  if (positionals.length > 0) {
    throw usageError(
      `\`dex ls\` takes no arguments (did you mean \`dex search "${positionals[0]}"\`?)`,
    );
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
    limit: parseLimit(flagString(values, "limit")),
  });

  if (ctx.json) {
    emitJsonOk(ctx, { workspace: context.workspace, project: context.project ?? null, decisions });
    return EXIT.OK;
  }

  if (decisions.length === 0) {
    ctx.out("No decisions yet.");
    return EXIT.OK;
  }

  const rows = decisions.map((decision) => [
    decision.ref,
    decision.status,
    decision.decisionType ?? "",
    decision.title,
    relativeAge(decision.updatedAt),
  ]);
  const lines = formatTable(
    [
      { header: "REF" },
      { header: "STATUS" },
      { header: "TYPE" },
      { header: "TITLE", max: 72 },
      { header: "AGE" },
    ],
    rows,
    (cell, column) => (column === 1 ? paintStatus(ctx.color, cell) : cell),
  );
  for (const line of lines) ctx.out(line);
  return EXIT.OK;
}
