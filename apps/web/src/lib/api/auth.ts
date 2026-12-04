import { type TokenKind, type TokenScope, tokenKindOf } from "@dex/core";
import { createClient } from "@supabase/supabase-js";
import type { MiddlewareHandler } from "hono";
import { SignJWT } from "jose";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ApiEnv } from "./context";
import { apiError } from "./errors";
import { sha256Hex } from "./token-crypto";

// PAT → ephemeral JWT bridge (DESIGN §7). The token itself never reaches Postgres:
// it is hashed, looked up with the service role, and traded for a 2-minute JWT whose
// `sub` is the owning user. From there on RLS — plus the restrictive scope/workspace
// policies of migration 0003 — is what actually enforces access.

const RATE_LIMIT_PER_MINUTE = 60;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const JWT_TTL_SECONDS = 120;
/** last_used_at is telemetry, not accounting: one write per token per minute is enough. */
const LAST_USED_THROTTLE_MS = 60_000;

interface TokenRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  name: string;
  kind: TokenKind;
  scopes: TokenScope[];
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
}

async function mintJwt(row: TokenRow): Promise<string> {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) throw new Error("SUPABASE_JWT_SECRET is not configured");

  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    role: "authenticated",
    aud: "authenticated",
    scopes: row.scopes,
    token_kind: row.kind,
    // Read by guard_decision_work_unit: "who checked this unit of work" is derived from the
    // caller in the database, so the name an agent signs with has to travel in the JWT.
    token_name: row.name,
  };
  // Read by api_workspace_allowed() in RLS: an agent token cannot escape its workspace
  // even if a handler forgets to filter.
  if (row.workspace_id) claims.workspace_scope = row.workspace_id;

  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(row.user_id)
    .setIssuedAt(now)
    .setExpirationTime(now + JWT_TTL_SECONDS)
    .sign(new TextEncoder().encode(secret));
}

export const authenticate: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return apiError("invalid_token", "missing bearer token");
  }
  const raw = header.slice("Bearer ".length).trim();
  if (!tokenKindOf(raw)) {
    return apiError("invalid_token", "token must start with dexp_ or dexw_");
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("api_token")
    .select("id, user_id, workspace_id, name, kind, scopes, expires_at, revoked_at, last_used_at")
    .eq("token_hash", sha256Hex(raw))
    .maybeSingle();

  if (error) return apiError("internal", "token lookup failed");
  const token = data as TokenRow | null;
  // One message for unknown / revoked / expired: never confirm that a token exists.
  if (!token || token.revoked_at || Date.parse(token.expires_at) <= Date.now()) {
    return apiError("invalid_token", "token is invalid, revoked or expired");
  }

  const { data: withinLimit, error: rateError } = await admin.rpc("check_rate_limit", {
    p_token: token.id,
    p_bucket: "api",
    p_limit: RATE_LIMIT_PER_MINUTE,
    p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
  });
  if (rateError) return apiError("internal", "rate limit check failed");
  if (withinLimit === false) {
    return apiError(
      "rate_limited",
      `more than ${RATE_LIMIT_PER_MINUTE} requests per minute for this token`,
    );
  }

  if (!token.last_used_at || Date.now() - Date.parse(token.last_used_at) > LAST_USED_THROTTLE_MS) {
    await admin
      .from("api_token")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", token.id);
  }

  const jwt = await mintJwt(token);
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
    {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );

  c.set("client", client);
  c.set("admin", admin);
  c.set("userId", token.user_id);
  c.set("tokenId", token.id);
  c.set("tokenKind", token.kind);
  c.set("tokenName", token.name);
  c.set("scopes", token.scopes);
  c.set("workspaceScope", token.workspace_id);

  await next();
};

/** Gate for a handler; the RLS layer repeats the check for writes. */
export function requireScope(...allowed: TokenScope[]): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const scopes = c.get("scopes");
    if (!allowed.some((scope) => scopes.includes(scope))) {
      return apiError(
        "insufficient_scope",
        `this endpoint requires one of these scopes: ${allowed.join(", ")}`,
      );
    }
    await next();
  };
}
