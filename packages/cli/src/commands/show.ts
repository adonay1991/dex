import type { DecisionEventRecord, EvidenceRecord, RelationRecord } from "@dex/api-client";
import { resolveRetractedIds } from "@dex/core";
import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { decisionUrl, normalizeRef } from "../decisions";
import { EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, isoDate, paint, paintStatus, truncate } from "../output";

export const SHOW_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
} as const satisfies FlagDefs;

/** Same ordering as the reference projection in @dex/core: instant, then record time. */
function byOccurrence(a: DecisionEventRecord, b: DecisionEventRecord): number {
  return (
    Date.parse(a.occurredAt) - Date.parse(b.occurredAt) ||
    Date.parse(a.recordedAt ?? a.occurredAt) - Date.parse(b.recordedAt ?? b.occurredAt) ||
    a.seq - b.seq
  );
}

function evidenceLabel(item: EvidenceRecord): string {
  const target = item.externalRef ?? item.url ?? "";
  if (item.excerpt) {
    const quote = truncate(item.excerpt, 72);
    return target ? `${target}  "${quote}"` : `"${quote}"`;
  }
  const url = item.url && item.url !== item.externalRef ? `  ${item.url}` : "";
  return `${target}${url}`.trim();
}

function relationLabel(relation: RelationRecord): string {
  const direction = relation.direction === "incoming" ? "←" : "→";
  const target = relation.targetRef ?? relation.targetId ?? "?";
  const title = relation.targetTitle ? `  ${truncate(relation.targetTitle, 60)}` : "";
  return `${relation.relationType} ${direction} ${target}${title}`;
}

export async function runShow(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, SHOW_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "show");

  const target = positionals[0];
  if (!target) throw usageError(ctx.t.show.missingRef);

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const detail = await client.getDecision(normalizeRef(ctx.t, target), context.workspace);

  if (ctx.json) {
    emitJsonOk(ctx, detail);
    return EXIT.OK;
  }

  const { decision } = detail;
  const dim = (text: string) => paint(ctx.color, "dim", text);
  const header = [
    decision.ref,
    paintStatus(ctx.color, decision.status),
    decision.decisionType,
    decision.projectSlug ?? context.project,
  ].filter((part) => part !== undefined && part !== null && part !== "");
  ctx.out(header.join(" · "));
  ctx.out(paint(ctx.color, "bold", decision.title));

  if (decision.statement) ctx.out(decision.statement);
  if (decision.context) {
    ctx.out("");
    ctx.out(ctx.t.show.context);
    for (const line of decision.context.split("\n")) ctx.out(`  ${line}`);
  }

  const meta: string[] = [];
  if (decision.workUnit) {
    meta.push(ctx.t.show.workUnit(decision.workUnit.ref, decision.workUnit.verifiedBy !== null));
  }
  if (decision.reviewBy) meta.push(ctx.t.show.reviewBy(decision.reviewBy));
  if (decision.tags && decision.tags.length > 0) {
    meta.push(ctx.t.show.tags(decision.tags.join(", ")));
  }
  if (decision.mergedIntoRef) meta.push(ctx.t.show.mergedInto(decision.mergedIntoRef));
  if (meta.length > 0) {
    ctx.out("");
    ctx.out(dim(meta.join(" · ")));
  }
  ctx.out(decisionUrl(client, context.workspace, decision));

  if (detail.evidence.length > 0) {
    ctx.out("");
    ctx.out(ctx.t.show.evidence(detail.evidence.length));
    for (const item of detail.evidence) {
      ctx.out(`  ${item.kind.padEnd(13)} ${evidenceLabel(item)}`.trimEnd());
    }
  }

  if (detail.relations.length > 0) {
    ctx.out("");
    ctx.out(ctx.t.show.relations(detail.relations.length));
    for (const relation of detail.relations) ctx.out(`  ${relationLabel(relation)}`);
  }

  if (detail.events.length > 0) {
    // Same resolution as the projection: retracting a retraction reinstates its target,
    // so a flat pass would mark as retracted an event the status says is in force.
    const retracted = resolveRetractedIds(
      detail.events.map((event) => ({
        id: event.id,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
        recordedAt: event.recordedAt ?? event.occurredAt,
        seq: event.seq,
        retractsEventId: event.retractsEventId ?? null,
      })),
    );
    ctx.out("");
    ctx.out(ctx.t.show.timeline(detail.events.length));
    for (const event of [...detail.events].sort(byOccurrence)) {
      const mark = retracted.has(event.id) ? dim(ctx.t.show.retracted) : "";
      const label = `${isoDate(event.occurredAt)}  ${event.eventType.padEnd(20)}`;
      const [first = "", ...rest] = (event.body ?? "").split("\n");
      ctx.out(`  ${label}${first}${mark}`.trimEnd());
      for (const line of rest) ctx.out(`  ${" ".repeat(label.length)}${line}`.trimEnd());
    }
  }

  return EXIT.OK;
}
