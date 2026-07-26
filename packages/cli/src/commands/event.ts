import type { AppendEventInput } from "@dex/api-client";
import { type DecisionEventType, USER_APPENDABLE_EVENT_TYPES } from "@dex/core";
import { type FlagDefs, flagBool, flagList, flagString } from "../args";
import { newIdempotencyKey, openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { isUuid, resolveDecision } from "../decisions";
import { EXIT, usageError } from "../errors";
import {
  COMMON_FLAGS,
  CONTEXT_FLAGS,
  dateToOccurredAt,
  parseCommandArgs,
  requireIsoDate,
} from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk } from "../output";

export const EVENT_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  date: { type: "string" },
  link: { type: "string", multiple: true },
  "review-by": { type: "string" },
  retracts: { type: "string" },
  "idempotency-key": { type: "string" },
} as const satisfies FlagDefs;

function requireEventType(value: string): DecisionEventType {
  const candidate = value.trim().toLowerCase();
  if ((USER_APPENDABLE_EVENT_TYPES as readonly string[]).includes(candidate)) {
    return candidate as DecisionEventType;
  }
  throw usageError(
    `unknown event type "${value}" — expected one of: ${USER_APPENDABLE_EVENT_TYPES.join(", ")}`,
  );
}

async function appendEventCommand(
  ctx: Ctx,
  fixedType: DecisionEventType | null,
  helpTopic: string,
): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, EVENT_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, helpTopic);

  const target = positionals[0];
  if (!target) {
    throw usageError(
      fixedType
        ? `missing decision ref — dex ${helpTopic} DEC-42 "<body>"`
        : 'missing decision ref — dex event DEC-42 <type> "<body>"',
    );
  }

  const eventType = fixedType ?? requireEventType(positionals[1] ?? "");
  const bodyParts = fixedType ? positionals.slice(1) : positionals.slice(2);
  const body = bodyParts.join(" ").trim();

  if (eventType === "retracted" && !flagString(values, "retracts")) {
    throw usageError("`retracted` needs --retracts <eventId> (a retraction targets one event)");
  }
  if (eventType === "review_extended" && !flagString(values, "review-by")) {
    throw usageError("`review_extended` needs --review-by YYYY-MM-DD");
  }

  const { client, config } = await openSession(ctx);
  // A uuid identifies the decision on its own; only `DEC-n` needs a workspace to be
  // resolved, so agents holding an id can append from anywhere without context.
  const workspace = isUuid(target)
    ? undefined
    : (
        await resolveWorkspaceContext(ctx, config, {
          workspace: flagString(values, "workspace"),
          project: flagString(values, "project"),
        })
      ).workspace;
  const decision = await resolveDecision(client, target, workspace);

  const input: AppendEventInput = { eventType };
  if (body !== "") input.body = body;
  const dateFlag = flagString(values, "date");
  if (dateFlag) input.occurredAt = dateToOccurredAt(requireIsoDate(dateFlag, "--date"));
  const reviewBy = flagString(values, "review-by");
  if (reviewBy) input.reviewBy = requireIsoDate(reviewBy, "--review-by");
  const retracts = flagString(values, "retracts");
  if (retracts) input.retractsEventId = retracts;
  const links = flagList(values, "link");
  if (links.length > 0) input.links = links;

  const event = await client.appendEvent(decision.id, input, {
    idempotencyKey: newIdempotencyKey(flagString(values, "idempotency-key")),
  });

  if (ctx.json) {
    emitJsonOk(ctx, { ref: decision.ref, decisionId: decision.id, event });
    return EXIT.OK;
  }
  ctx.out(`Appended ${event.eventType} to ${decision.ref} (seq ${event.seq})`);
  return EXIT.OK;
}

export function runEvent(ctx: Ctx): Promise<number> {
  return appendEventCommand(ctx, null, "event");
}

export function runConsequence(ctx: Ctx): Promise<number> {
  return appendEventCommand(ctx, "consequence_observed", "consequence");
}

export function runReaffirm(ctx: Ctx): Promise<number> {
  return appendEventCommand(ctx, "reaffirmed", "reaffirm");
}
