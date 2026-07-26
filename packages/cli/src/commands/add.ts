import type { CreateDecisionInput, CreatedDecision, DexClient } from "@dex/api-client";
import { DexDuplicateError } from "@dex/api-client";
import { DEFAULT_PARTICIPANT_ROLE, type ParticipantRole } from "@dex/core";
import { type FlagDefs, type FlagValues, flagBool, flagList, flagString } from "../args";
import { newIdempotencyKey, openSession, resolveWorkspaceContext } from "../client";
import type { WorkspaceContext } from "../context";
import type { Ctx } from "../ctx";
import { decisionUrl } from "../decisions";
import { DuplicateCliError, EXIT, usageError } from "../errors";
import {
  COMMON_FLAGS,
  CONTEXT_FLAGS,
  dateToOccurredAt,
  parseCommandArgs,
  requireDecisionType,
  requireInitialStatus,
  requireIsoDate,
} from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, paintStatus } from "../output";

/** Flags of the capture path; `supersede` reuses them for the successor decision. */
export const ADD_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  type: { type: "string", alias: "t" },
  why: { type: "string", alias: "w" },
  statement: { type: "string", alias: "s" },
  status: { type: "string" },
  draft: { type: "boolean" },
  date: { type: "string" },
  "review-by": { type: "string" },
  link: { type: "string", multiple: true },
  tag: { type: "string", multiple: true },
  with: { type: "string", multiple: true },
  force: { type: "boolean" },
  "idempotency-key": { type: "string" },
} as const satisfies FlagDefs;

/** Names (and aliases) that mark an invocation as `add` even without the command word. */
export const ADD_FLAG_TOKENS: readonly string[] = [
  ...Object.keys(ADD_FLAGS).map((name) => `--${name}`),
  ...Object.values(ADD_FLAGS)
    .map((def) => ("alias" in def && def.alias ? `-${def.alias}` : null))
    .filter((token): token is string => token !== null),
];

/**
 * Builds the create payload from parsed flags. `--status` defaults to `decided`:
 * a human typing the command IS the explicit decision (the server still forces
 * `draft` for agent tokens).
 */
export function buildCreateInput(
  title: string,
  values: FlagValues,
  context: WorkspaceContext,
): CreateDecisionInput {
  if (title.trim().length < 3) {
    throw usageError("the title must be at least 3 characters");
  }

  const typeFlag = flagString(values, "type");
  const decisionType = typeFlag ? requireDecisionType(typeFlag) : undefined;
  const reviewByFlag = flagString(values, "review-by");
  const reviewBy = reviewByFlag ? requireIsoDate(reviewByFlag, "--review-by") : undefined;

  if (decisionType === "workaround" && !reviewBy) {
    throw usageError(
      "a workaround needs --review-by YYYY-MM-DD (temporary debt must carry a review date)",
    );
  }

  const statusFlag = flagString(values, "status");
  const initialStatus = flagBool(values, "draft")
    ? ("draft" as const)
    : statusFlag
      ? requireInitialStatus(statusFlag)
      : ("decided" as const);

  const dateFlag = flagString(values, "date");
  const occurredAt = dateFlag ? dateToOccurredAt(requireIsoDate(dateFlag, "--date")) : undefined;

  const tags = flagList(values, "tag");
  const links = flagList(values, "link");
  // Contract: participants captured from the CLI are `consulted`, never `decider`.
  const participantRole: ParticipantRole = DEFAULT_PARTICIPANT_ROLE;
  const participants = flagList(values, "with").map((displayName) => ({
    displayName,
    role: participantRole,
  }));

  const input: CreateDecisionInput = {
    workspaceSlug: context.workspace,
    title: title.trim(),
    initialStatus,
  };
  if (context.project) input.projectSlug = context.project;
  const statement = flagString(values, "statement");
  if (statement) input.statement = statement;
  const why = flagString(values, "why");
  if (why) input.context = why;
  if (decisionType) input.decisionType = decisionType;
  if (occurredAt) input.occurredAt = occurredAt;
  if (reviewBy) input.reviewBy = reviewBy;
  if (tags.length > 0) input.tags = tags;
  if (participants.length > 0) input.participants = participants;
  if (links.length > 0) input.links = links;
  return input;
}

/**
 * Creates a decision, translating the 409 dedupe answer into the CLI's own exit code
 * with the message that tells an agent what to do instead (DESIGN §4.8).
 */
export async function createDecision(
  client: DexClient,
  input: CreateDecisionInput,
  options: { force?: boolean; idempotencyKey?: string },
): Promise<CreatedDecision> {
  try {
    return await client.createDecision(input, {
      force: options.force,
      idempotencyKey: newIdempotencyKey(options.idempotencyKey),
    });
  } catch (error) {
    if (error instanceof DexDuplicateError) {
      const duplicate = error.duplicate;
      const lines = duplicate
        ? [
            `Similar decision exists: ${duplicate.ref} ${duplicate.title}`.trimEnd(),
            duplicate.url,
            `Use --force to create anyway, or \`dex event ${duplicate.ref} noted "<what changed>"\``,
          ].filter((line) => line !== "")
        : [error.message, "Use --force to create anyway."];
      throw new DuplicateCliError(lines.join("\n"), duplicate);
    }
    throw error;
  }
}

export async function runAdd(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, ADD_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "add");

  const title = positionals[0];
  if (!title) throw usageError('missing title — dex "<title>" [flags]');
  if (positionals.length > 1) {
    throw usageError(
      `unexpected extra arguments (${positionals.slice(1).join(" ")}) — quote the whole title`,
    );
  }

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

  if (ctx.json) {
    emitJsonOk(ctx, {
      id: decision.id,
      ref: decision.ref,
      number: decision.number,
      status: decision.status,
      title: decision.title,
      url,
      workspace: context.workspace,
      project: context.project ?? null,
    });
    return EXIT.OK;
  }

  const scope = context.project ?? context.workspace;
  ctx.out(`Created ${decision.ref} · ${paintStatus(ctx.color, decision.status)} · ${scope}`);
  ctx.out(url);
  return EXIT.OK;
}
