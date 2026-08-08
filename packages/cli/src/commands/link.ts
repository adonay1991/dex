import type { CreatedEvidence } from "@dex/api-client";
import { parseEvidenceRef } from "@dex/core";
import { type FlagDefs, flagBool, flagString } from "../args";
import { newIdempotencyKey, openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { isUuid, resolveDecision } from "../decisions";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, truncate } from "../output";

export const LINK_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  excerpt: { type: "string" },
  "idempotency-key": { type: "string" },
} as const satisfies FlagDefs;

export async function runLink(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, LINK_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "link");

  const target = positionals[0];
  if (!target) throw usageError(ctx.t.link.missingRef);

  const rawRefs = positionals.slice(1);
  const excerptFlag = flagString(values, "excerpt");
  if (rawRefs.length === 0 && excerptFlag === undefined) {
    throw usageError(ctx.t.link.nothingToLink);
  }

  // Client-side validation: the server parses the ref too, but failing here keeps a
  // typo from silently becoming a `url` evidence row.
  const invalid = rawRefs.filter((ref) => parseEvidenceRef(ref) === null);
  if (invalid.length > 0) {
    throw usageError(ctx.t.link.unrecognized(invalid.map((ref) => `"${ref}"`).join(", ")));
  }

  let excerpt: string | undefined;
  if (excerptFlag !== undefined) {
    if (excerptFlag === "-") {
      if (ctx.stdinIsTty) {
        throw usageError(ctx.t.link.excerptNeedsStdin);
      }
      excerpt = (await ctx.readStdin()).trim();
      if (excerpt === "") throw usageError(ctx.t.link.excerptEmptyStdin);
    } else {
      excerpt = excerptFlag;
    }
  }

  const { client, config } = await openSession(ctx);
  // Same as `dex event`: a uuid needs no workspace context to be resolved.
  const workspace = isUuid(target)
    ? undefined
    : (
        await resolveWorkspaceContext(ctx, config, {
          workspace: flagString(values, "workspace"),
          project: flagString(values, "project"),
          strict: true,
        })
      ).workspace;
  const decision = await resolveDecision(ctx.t, client, target, workspace);
  const keyOverride = flagString(values, "idempotency-key");

  const created: CreatedEvidence[] = [];
  for (const ref of rawRefs) {
    created.push(
      await client.addEvidence(
        decision.id,
        { ref },
        { idempotencyKey: newIdempotencyKey(keyOverride) },
      ),
    );
  }
  if (excerpt !== undefined) {
    created.push(
      await client.addEvidence(
        decision.id,
        { excerpt },
        { idempotencyKey: newIdempotencyKey(keyOverride) },
      ),
    );
  }

  if (ctx.json) {
    emitJsonOk(ctx, { ref: decision.ref, decisionId: decision.id, evidence: created });
    return EXIT.OK;
  }

  // The whole sentence is one entry: Spanish agrees the participle with the noun
  // ("Adjuntada 1 prueba" / "Adjuntadas 3 pruebas"), which no English plural suffix
  // can express.
  ctx.out(ctx.t.link.linked(created.length, decision.ref));
  for (const item of created) {
    const label = item.externalRef ?? item.url ?? "";
    const kind = item.kind ?? ctx.t.link.evidenceFallbackKind;
    ctx.out(`  ${kind.padEnd(13)} ${truncate(label, 72)}`.trimEnd());
  }
  return EXIT.OK;
}
