import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { normalizeRef } from "../decisions";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk } from "../output";

export const UNIT_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  verified: { type: "boolean" },
} as const satisfies FlagDefs;

/**
 * `dex unit DEC-42 284996` — ties a decision to its unit of work, or corrects it. This is
 * how a draft captured before anyone knew where it belonged becomes acceptable: accepting
 * requires a unit of work (proposal 2026-12-03, C7). Agent tokens may do it too; it does
 * not promote the draft.
 */
export async function runUnit(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, UNIT_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "unit");

  const [target, unit, ...extra] = positionals;
  if (!(target && unit)) throw usageError(ctx.t.unit.missingArguments);
  if (extra.length > 0) throw usageError(ctx.t.unit.extraArguments(extra.join(" ")));

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const ref = normalizeRef(ctx.t, target);
  const verified = flagBool(values, "verified");
  const result = await client.setWorkUnit(
    ref,
    { workUnit: unit, workUnitVerified: verified },
    context.workspace,
  );

  if (ctx.json) {
    emitJsonOk(ctx, { ref, workUnit: result.workUnit });
    return EXIT.OK;
  }
  // What the server stored, not what was asked: it decides whether the mark holds.
  ctx.out(ctx.t.unit.set(ref, result.workUnit.ref, result.workUnit.verified));
  return EXIT.OK;
}
