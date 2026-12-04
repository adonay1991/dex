import type { CreateDecisionInput, CreatedDecision, DexClient } from "@dex/api-client";
import { DexDuplicateError } from "@dex/api-client";
import { DEFAULT_PARTICIPANT_ROLE, type ParticipantRole } from "@dex/core";
import { type FlagDefs, type FlagValues, flagBool, flagList, flagString } from "../args";
import { newIdempotencyKey, openSession, resolveWorkspaceContext } from "../client";
import { currentBranch, type WorkspaceContext } from "../context";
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
import type { Messages } from "../i18n";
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
  unit: { type: "string", alias: "u" },
  "unit-verified": { type: "boolean" },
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
  t: Messages,
  title: string,
  values: FlagValues,
  context: WorkspaceContext,
): CreateDecisionInput {
  if (title.trim().length < 3) throw usageError(t.add.titleTooShort);

  const typeFlag = flagString(values, "type");
  const decisionType = typeFlag ? requireDecisionType(t, typeFlag) : undefined;
  const reviewByFlag = flagString(values, "review-by");
  const reviewBy = reviewByFlag ? requireIsoDate(t, reviewByFlag, "--review-by") : undefined;

  if (decisionType === "workaround" && !reviewBy) {
    throw usageError(t.add.workaroundNeedsReview);
  }

  const statusFlag = flagString(values, "status");
  const initialStatus = flagBool(values, "draft")
    ? ("draft" as const)
    : statusFlag
      ? requireInitialStatus(t, statusFlag)
      : ("decided" as const);

  const dateFlag = flagString(values, "date");
  const occurredAt = dateFlag ? dateToOccurredAt(requireIsoDate(t, dateFlag, "--date")) : undefined;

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
  const unit = flagString(values, "unit");
  if (unit) input.workUnit = unit;
  if (flagBool(values, "unit-verified")) {
    if (!unit) throw usageError(t.add.unitVerifiedNeedsUnit);
    input.workUnitVerified = true;
  }
  return input;
}

/**
 * Without --unit, send the branch the command runs on: the server infers the unit of work
 * from it with the project's kind (`feat/284996-…` → 284996, `feat/login-rate-limit` →
 * login-rate-limit). The CLI does not infer itself — it does not know the project's kind.
 */
export async function withBranch(
  ctx: Ctx,
  input: CreateDecisionInput,
): Promise<CreateDecisionInput> {
  if (input.workUnit) return input;
  const branch = await currentBranch(ctx.cwd);
  return branch ? { ...input, branch } : input;
}

/**
 * The line that says what the new decision is tied to. A unit inferred from the branch is a
 * guess the person should see; no unit at all means the decision cannot be accepted yet.
 */
export function workUnitLine(
  t: Messages,
  decision: CreatedDecision,
  input: CreateDecisionInput,
): string {
  const unit = decision.workUnit;
  if (!unit) return t.add.noWorkUnit(decision.ref);
  return unit.source === "branch" && input.branch
    ? t.add.workUnitFromBranch(unit.ref, input.branch)
    : t.add.workUnitTyped(unit.ref);
}

/**
 * Creates a decision, translating the 409 dedupe answer into the CLI's own exit code
 * with the message that tells an agent what to do instead (DESIGN §4.8).
 */
export async function createDecision(
  t: Messages,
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
            t.add.duplicateFound(duplicate.ref, duplicate.title).trimEnd(),
            duplicate.url,
            t.add.duplicateAdvice(duplicate.ref),
          ].filter((line) => line !== "")
        : [error.message, t.add.duplicateAdviceShort];
      throw new DuplicateCliError(lines.join("\n"), duplicate);
    }
    throw error;
  }
}

export async function runAdd(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, ADD_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "add");

  const title = positionals[0];
  if (!title) throw usageError(ctx.t.add.missingTitle);
  if (positionals.length > 1) {
    throw usageError(ctx.t.add.extraArguments(positionals.slice(1).join(" ")));
  }

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
    strict: true,
  });

  const input = await withBranch(ctx, buildCreateInput(ctx.t, title, values, context));
  const decision = await createDecision(ctx.t, client, input, {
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
      workUnit: decision.workUnit ?? null,
    });
    return EXIT.OK;
  }

  const scope = context.project ?? context.workspace;
  ctx.out(ctx.t.add.created(decision.ref, paintStatus(ctx.color, decision.status), scope));
  ctx.out(url);
  ctx.out(workUnitLine(ctx.t, decision, input));
  return EXIT.OK;
}
