import { createHash } from "node:crypto";

/** Tokens are stored hashed everywhere (PATs, invitations, share links). */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
