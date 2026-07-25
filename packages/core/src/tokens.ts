import type { TokenScope } from "./enums";

// API token contract (DESIGN §3). Only prefixes and shapes live here — hashing,
// generation and storage are server concerns.

/** Personal access token (human; inherits the user's memberships). */
export const PERSONAL_TOKEN_PREFIX = "dexp_";
/** Agent token (workspace-scoped, capture-only, short TTL). */
export const AGENT_TOKEN_PREFIX = "dexw_";

export type TokenKind = "personal" | "agent";

export function tokenKindOf(token: string): TokenKind | null {
  if (token.startsWith(PERSONAL_TOKEN_PREFIX)) return "personal";
  if (token.startsWith(AGENT_TOKEN_PREFIX)) return "agent";
  return null;
}

/** Agent tokens carry exactly this scope set — create/read decisions, never admin. */
export const AGENT_TOKEN_SCOPES = ["capture"] as const satisfies readonly TokenScope[];

/** Contract: agent tokens expire in 30–90 days; never the human PAT in agent sessions. */
export const AGENT_TOKEN_TTL_DAYS = { min: 30, max: 90, default: 90 } as const;
