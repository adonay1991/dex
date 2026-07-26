import type { DecisionDetail, DecisionRecord, DexClient } from "@dex/api-client";
import { decisionPath, decisionUuidPath, formatDecisionRef, parseDecisionRef } from "@dex/core";
import { usageError } from "./errors";
import type { Messages } from "./i18n";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value.trim());
}

/** Accepts `DEC-42`, `dec-42`, `#DEC-42` or a uuid; anything else is a usage error. */
export function normalizeRef(t: Messages, input: string): string {
  const trimmed = input.trim();
  if (isUuid(trimmed)) return trimmed.toLowerCase();
  const number = parseDecisionRef(trimmed);
  if (number === null) throw usageError(t.refs.notADecisionRef(input));
  return formatDecisionRef(number);
}

/**
 * Turns a ref into the uuid the mutation endpoints need. A uuid is used as-is (no
 * roundtrip); `DEC-n` costs one GET, which also validates the workspace.
 */
export async function resolveDecision(
  t: Messages,
  client: DexClient,
  ref: string,
  workspace?: string,
): Promise<{ id: string; ref: string; detail: DecisionDetail | null }> {
  const normalized = normalizeRef(t, ref);
  if (isUuid(normalized)) return { id: normalized, ref: normalized, detail: null };
  const detail = await client.getDecision(normalized, workspace);
  return { id: detail.decision.id, ref: detail.decision.ref ?? normalized, detail };
}

/** Permalink: whatever the API returned, else rebuilt from the canonical path shape. */
export function decisionUrl(
  client: DexClient,
  workspace: string,
  decision: Pick<DecisionRecord, "url" | "ref" | "number" | "id">,
): string {
  if (decision.url) return decision.url;
  const number = decision.number ?? (decision.ref ? parseDecisionRef(decision.ref) : null);
  if (number !== null && number !== undefined) {
    return `${client.baseUrl}${decisionPath(workspace, number)}`;
  }
  return `${client.baseUrl}${decisionUuidPath(decision.id)}`;
}
