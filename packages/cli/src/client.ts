import { DexClient } from "@dex/api-client";
import { type DexConfig, type ResolvedAuth, readConfig, requireToken, resolveAuth } from "./config";
import { findDexToml, resolveContext, type WorkspaceContext } from "./context";
import type { Ctx } from "./ctx";
import { usageError } from "./errors";
import { VERSION } from "./version";

export interface Session {
  client: DexClient;
  config: DexConfig;
  auth: ResolvedAuth;
}

/** Reads config + env and builds an authenticated client (exit 3 when no token). */
export async function openSession(ctx: Ctx): Promise<Session> {
  const config = await readConfig(ctx.env);
  const auth = resolveAuth(config, ctx.env);
  const token = requireToken(auth);
  const client = new DexClient({
    baseUrl: auth.apiUrl,
    token,
    fetch: ctx.fetchImpl,
    userAgent: `dex-cli/${VERSION}`,
  });
  return { client, config, auth };
}

export interface ContextOptions {
  workspace?: string;
  project?: string;
}

/**
 * Resolves the workspace/project a command operates on: explicit flags → `.dex.toml`
 * walking up from cwd → config defaults. Missing workspace is a usage error (exit 2)
 * with the three ways to fix it.
 */
export async function resolveWorkspaceContext(
  ctx: Ctx,
  config: DexConfig,
  options: ContextOptions,
): Promise<WorkspaceContext> {
  const file = await findDexToml(ctx.cwd);
  const resolved = resolveContext({
    explicitWorkspace: options.workspace,
    explicitProject: options.project,
    file: file?.values ?? null,
    config,
  });
  if (!resolved) {
    throw usageError(
      "no workspace in context — pass --workspace <slug>, add a .dex.toml to this repo " +
        '(workspace = "…"), or set a default with `dex use <workspace>`',
    );
  }
  return resolved;
}

export function newIdempotencyKey(override?: string): string {
  return override ?? crypto.randomUUID();
}
