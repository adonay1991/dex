import { createHash, randomBytes } from "node:crypto";
import type { TokenKind } from "@dex/core";
import { AGENT_TOKEN_PREFIX, AGENT_TOKEN_TTL_DAYS, PERSONAL_TOKEN_PREFIX } from "@dex/core";

// Token minting and hashing. The plaintext exists exactly twice: in the response that
// shows it once, and in the operator's clipboard. What lands in Postgres is sha256 plus
// the first characters, which identify a token without being usable as one.

export const TOKEN_PREFIX_LENGTH = 10;
/** Contract §3: agent tokens are short-lived; a human PAT lasts a year. */
export const PERSONAL_TOKEN_TTL_DAYS = 365;
const DAY_MS = 86_400_000;
export const INVITATION_TTL_DAYS = 7;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface GeneratedToken {
  plaintext: string;
  hash: string;
  prefix: string;
  expiresAt: string;
}

export function generateApiToken(kind: TokenKind): GeneratedToken {
  const prefix = kind === "agent" ? AGENT_TOKEN_PREFIX : PERSONAL_TOKEN_PREFIX;
  // 32 bytes of CSPRNG → 43 base64url chars; the prefix is what makes a leaked token
  // greppable in logs and revocable on sight.
  const plaintext = `${prefix}${randomBytes(32).toString("base64url")}`;
  const days = kind === "agent" ? AGENT_TOKEN_TTL_DAYS.default : PERSONAL_TOKEN_TTL_DAYS;
  return {
    plaintext,
    hash: sha256Hex(plaintext),
    prefix: plaintext.slice(0, TOKEN_PREFIX_LENGTH),
    expiresAt: new Date(Date.now() + days * DAY_MS).toISOString(),
  };
}

export function generateInvitationToken(): { plaintext: string; hash: string; expiresAt: string } {
  const plaintext = randomBytes(32).toString("base64url");
  return {
    plaintext,
    hash: sha256Hex(plaintext),
    expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * DAY_MS).toISOString(),
  };
}
