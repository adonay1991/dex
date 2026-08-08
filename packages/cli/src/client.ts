import { DexClient } from "@dex/api-client";
import { type DexConfig, type ResolvedAuth, readConfig, requireToken, resolveAuth } from "./config";
import { findDexToml, findRepoRoot, resolveContext, type WorkspaceContext } from "./context";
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
  const config = await readConfig(ctx.t, ctx.env);
  const auth = resolveAuth(config, ctx.env);
  const token = requireToken(ctx.t, auth);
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
  /**
   * Set by the commands that WRITE (DEC-4). Inside a git repository with no `.dex.toml`,
   * the config default is refused instead of silently accepted: that fall back is how
   * DEC-26, a decision about dex, ended up filed in atlax/casara, where it still is.
   *
   * Reading stays lenient on purpose — a list from the wrong project confuses you for a
   * second, a decision written into it leaves a record nothing can move.
   */
  strict?: boolean;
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
  // Only when nothing explicit was passed: `--workspace` IS the operator saying where
  // this goes, and it is the first way out the error itself points at.
  if (options.strict && !file && !options.workspace) {
    const repoRoot = await findRepoRoot(ctx.cwd);
    if (repoRoot) throw usageError(ctx.t.context.noFileInRepo(repoRoot));
  }
  const resolved = resolveContext({
    explicitWorkspace: options.workspace,
    explicitProject: options.project,
    file: file?.values ?? null,
    config,
  });
  if (!resolved) throw usageError(ctx.t.context.noWorkspace);
  return resolved;
}

export function newIdempotencyKey(override?: string): string {
  return override ?? crypto.randomUUID();
}
