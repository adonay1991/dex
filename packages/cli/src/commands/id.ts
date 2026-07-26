import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { decisionUrl, normalizeRef } from "../decisions";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk } from "../output";

export const ID_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
} as const satisfies FlagDefs;

/** Resolves a ref to its permalink. Shared by `dex id` and `dex open`. */
export async function resolvePermalink(
  ctx: Ctx,
  ref: string,
  options: { workspace?: string; project?: string },
): Promise<{ url: string; refLabel: string; workspace: string }> {
  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, options);
  const detail = await client.getDecision(normalizeRef(ref), context.workspace);
  return {
    url: decisionUrl(client, context.workspace, detail.decision),
    refLabel: detail.decision.ref,
    workspace: context.workspace,
  };
}

export async function runId(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, ID_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "id");

  const target = positionals[0];
  if (!target) throw usageError("missing decision ref — dex id DEC-42");

  const { url, refLabel } = await resolvePermalink(ctx, target, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  // Bare URL on stdout: this command exists to be piped.
  if (ctx.json) emitJsonOk(ctx, { ref: refLabel, url });
  else ctx.out(url);
  return EXIT.OK;
}
