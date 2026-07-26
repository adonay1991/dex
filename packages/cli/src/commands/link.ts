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
  if (!target) throw usageError("missing decision ref — dex link DEC-42 PR#470");

  const rawRefs = positionals.slice(1);
  const excerptFlag = flagString(values, "excerpt");
  if (rawRefs.length === 0 && excerptFlag === undefined) {
    throw usageError("nothing to link — pass evidence refs and/or --excerpt");
  }

  // Client-side validation: the server parses the ref too, but failing here keeps a
  // typo from silently becoming a `url` evidence row.
  const invalid = rawRefs.filter((ref) => parseEvidenceRef(ref) === null);
  if (invalid.length > 0) {
    throw usageError(
      `unrecognized evidence: ${invalid.map((ref) => `"${ref}"`).join(", ")} — expected PR#470, ` +
        "a github/ADO URL, a commit SHA, AB#1234, meeting:YYYY-MM-DD, or any https:// URL " +
        "(use --excerpt for free text)",
    );
  }

  let excerpt: string | undefined;
  if (excerptFlag !== undefined) {
    if (excerptFlag === "-") {
      if (ctx.stdinIsTty) {
        throw usageError("--excerpt - reads stdin, but nothing is piped in");
      }
      excerpt = (await ctx.readStdin()).trim();
      if (excerpt === "") throw usageError("--excerpt - got empty stdin");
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
        })
      ).workspace;
  const decision = await resolveDecision(client, target, workspace);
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

  const noun = created.length === 1 ? "item" : "items";
  ctx.out(`Linked ${created.length} evidence ${noun} to ${decision.ref}`);
  for (const item of created) {
    const label = item.externalRef ?? item.url ?? "";
    ctx.out(`  ${(item.kind ?? "evidence").padEnd(13)} ${truncate(label, 72)}`.trimEnd());
  }
  return EXIT.OK;
}
