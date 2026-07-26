import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, formatTable, paintStatus } from "../output";

export const SEARCH_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
} as const satisfies FlagDefs;

export async function runSearch(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, SEARCH_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "search");

  const query = positionals.join(" ").trim();
  if (query === "") throw usageError(ctx.t.search.missingQuery);

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const results = await client.search(context.workspace, query);

  if (ctx.json) {
    emitJsonOk(ctx, { workspace: context.workspace, query, results });
    return EXIT.OK;
  }

  if (results.length === 0) {
    ctx.out(ctx.t.search.noMatch(query));
    return EXIT.OK;
  }

  const lines = formatTable(
    [
      { header: ctx.t.table.ref },
      { header: ctx.t.table.status },
      { header: ctx.t.table.title, max: 80 },
    ],
    results.map((result) => [result.ref, result.status, result.title]),
    (cell, column) => (column === 1 ? paintStatus(ctx.color, cell) : cell),
  );
  for (const line of lines) ctx.out(line);
  return EXIT.OK;
}
