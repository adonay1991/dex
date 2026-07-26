import type { TokenKind, TokenScope } from "@dex/core";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What the auth middleware puts on the request context.
 *
 * `client` is the ONLY client business handlers may use: it carries a short-lived JWT
 * minted for the token's user, so RLS decides what the request can see and write.
 * `admin` bypasses RLS and exists for the three things that must happen before (or
 * outside) any user identity: token lookup, rate limiting and idempotency records.
 */
export interface ApiVariables {
  client: SupabaseClient;
  admin: SupabaseClient;
  userId: string;
  tokenId: string;
  tokenKind: TokenKind;
  tokenName: string;
  scopes: TokenScope[];
  /** Workspace id an agent token is confined to; null for personal tokens. */
  workspaceScope: string | null;
}

export type ApiEnv = { Variables: ApiVariables };
