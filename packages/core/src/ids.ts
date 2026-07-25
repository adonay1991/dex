// Human-readable decision refs and permalinks (canonical contract, DESIGN §3).
// Numbering is per WORKSPACE (identity decoupled from project location).

export const DECISION_REF_PREFIX = "DEC";

const REF_RE = /^#?dec-(\d{1,9})$/i;

export function formatDecisionRef(number: number): string {
  if (!Number.isInteger(number) || number <= 0) {
    throw new RangeError(`decision number must be a positive integer, got ${number}`);
  }
  return `${DECISION_REF_PREFIX}-${number}`;
}

/** Accepts "DEC-141", "dec-141" and "#DEC-141". Returns the number, or null. */
export function parseDecisionRef(input: string): number | null {
  const m = REF_RE.exec(input.trim());
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 10);
  return n > 0 ? n : null;
}

/** Canonical human permalink path: `/{ws}/d/DEC-141`. */
export function decisionPath(workspaceSlug: string, number: number): string {
  return `/${workspaceSlug}/d/${formatDecisionRef(number)}`;
}

/** Immutable permalink path: `/d/{uuid}`. */
export function decisionUuidPath(uuid: string): string {
  return `/d/${uuid}`;
}
