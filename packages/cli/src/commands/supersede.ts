import type { FlagDefs } from "../args";
import { flagBool, flagString } from "../args";
import { newIdempotencyKey, openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { decisionUrl, normalizeRef } from "../decisions";
import { CliError, EXIT, usageError } from "../errors";
import { parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, paintStatus } from "../output";
import { ADD_FLAGS, buildCreateInput, createDecision } from "./add";

export const SUPERSEDE_FLAGS = {
  ...ADD_FLAGS,
  note: { type: "string" },
} as const satisfies FlagDefs;

/** Three writes, one command: create the successor, relate it, project both statuses. */
export async function runSupersede(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, SUPERSEDE_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "supersede");

  const predecessor = positionals[0];
  const title = positionals[1];
  if (!predecessor || !title) {
    throw usageError('missing arguments — dex supersede DEC-12 "<new title>"');
  }
  if (positionals.length > 2) {
    throw usageError(
      `unexpected extra arguments (${positionals.slice(2).join(" ")}) — quote the whole title`,
    );
  }
  const predecessorRef = normalizeRef(predecessor);

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const input = buildCreateInput(title, values, context);
  const decision = await createDecision(client, input, {
    force: flagBool(values, "force"),
    idempotencyKey: flagString(values, "idempotency-key"),
  });
  const url = decisionUrl(client, context.workspace, decision);

  const note = flagString(values, "note");
  try {
    await client.supersede(decision.id, note ? { predecessorRef, note } : { predecessorRef }, {
      idempotencyKey: newIdempotencyKey(),
    });
  } catch (error) {
    // The successor already exists; say so instead of leaving a mystery half-write.
    throw new CliError(
      `${decision.ref} was created (${url}) but the supersede relation failed: ` +
        `${(error as Error).message}. Retry with \`dex supersede\` on ${decision.ref} once fixed.`,
      "supersede_failed",
    );
  }

  if (ctx.json) {
    emitJsonOk(ctx, {
      decision: {
        id: decision.id,
        ref: decision.ref,
        number: decision.number,
        status: decision.status,
        title: decision.title,
        url,
      },
      supersedes: predecessorRef,
      workspace: context.workspace,
      project: context.project ?? null,
    });
    return EXIT.OK;
  }

  const scope = context.project ?? context.workspace;
  ctx.out(`Created ${decision.ref} · ${paintStatus(ctx.color, decision.status)} · ${scope}`);
  ctx.out(url);
  ctx.out(`${decision.ref} supersedes ${predecessorRef}`);
  return EXIT.OK;
}
