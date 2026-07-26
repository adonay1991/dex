import { DexClient } from "@dex/api-client";
import { tokenKindOf } from "@dex/core";
import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession } from "../client";
import {
  configPath,
  DEFAULT_API_URL,
  type DexConfig,
  readConfig,
  resolveAuth,
  writeConfig,
} from "../config";
import { parseUseTarget } from "../context";
import type { Ctx } from "../ctx";
import { CliError, EXIT, usageError } from "../errors";
import { COMMON_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk, formatTable } from "../output";
import { VERSION } from "../version";

export const LOGIN_FLAGS = {
  ...COMMON_FLAGS,
  token: { type: "string" },
  "api-url": { type: "string" },
} as const satisfies FlagDefs;

export const USE_FLAGS = { ...COMMON_FLAGS } as const satisfies FlagDefs;

function workspaceLines(
  workspaces: { slug: string; name: string; role: string }[],
  config: DexConfig,
): string[] {
  const rows = workspaces.map((workspace) => [
    workspace.slug === config.defaultWorkspace ? `* ${workspace.slug}` : `  ${workspace.slug}`,
    workspace.name,
    workspace.role,
  ]);
  return formatTable([{ header: "  SLUG" }, { header: "NAME" }, { header: "ROLE" }], rows);
}

export async function runLogin(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, LOGIN_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "login");
  if (positionals.length > 0) {
    throw usageError("`dex login` takes no arguments — pass --token <token>");
  }

  const config = await readConfig(ctx.env);
  const token = flagString(values, "token") ?? ctx.env.DEX_TOKEN?.trim();
  if (!token) {
    throw usageError(
      "missing token — create one in the app (Settings → API tokens) and run " +
        "`dex login --token dexp_…`",
    );
  }
  if (tokenKindOf(token) === null && !ctx.json) {
    ctx.err("warning: tokens normally start with dexp_ (human) or dexw_ (agent)");
  }

  const apiUrl = flagString(values, "api-url")?.trim() || config.apiUrl || DEFAULT_API_URL;
  const client = new DexClient({
    baseUrl: apiUrl,
    token,
    fetch: ctx.fetchImpl,
    userAgent: `dex-cli/${VERSION}`,
  });
  const me = await client.me();

  const next: DexConfig = { ...config, apiUrl: client.baseUrl, token };
  // A single-workspace identity gets it as default: the common case is one tenant.
  if (!next.defaultWorkspace && me.workspaces.length === 1) {
    next.defaultWorkspace = me.workspaces[0]?.slug;
  }
  const path = await writeConfig(ctx.env, next);

  if (ctx.json) {
    emitJsonOk(ctx, {
      apiUrl: client.baseUrl,
      configPath: path,
      user: me.user,
      tokenKind: me.tokenKind,
      scopes: me.scopes,
      workspaces: me.workspaces,
      defaultWorkspace: next.defaultWorkspace ?? null,
    });
    return EXIT.OK;
  }

  ctx.out(`Logged in to ${client.baseUrl} as ${me.user.displayName}`);
  ctx.out(`Token: ${me.tokenKind} · scopes: ${me.scopes.join(", ") || "none"}`);
  if (me.workspaces.length > 0) {
    ctx.out("");
    for (const line of workspaceLines(me.workspaces, next)) ctx.out(line);
  }
  ctx.out("");
  ctx.out(`Saved to ${path} (mode 600)`);
  return EXIT.OK;
}

export async function runLogout(ctx: Ctx): Promise<number> {
  const { values } = parseCommandArgs(ctx, COMMON_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "logout");

  const config = await readConfig(ctx.env);
  const had = Boolean(config.token);
  const next: DexConfig = { ...config };
  next.token = undefined;
  const path = await writeConfig(ctx.env, next);

  if (ctx.json) {
    emitJsonOk(ctx, { configPath: path, removed: had });
    return EXIT.OK;
  }
  ctx.out(had ? `Token removed from ${path}` : `No stored token in ${path}`);
  if (ctx.env.DEX_TOKEN) {
    ctx.out("Note: DEX_TOKEN is still set in this environment and takes precedence.");
  }
  return EXIT.OK;
}

export async function runWhoami(ctx: Ctx): Promise<number> {
  const { values } = parseCommandArgs(ctx, COMMON_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "whoami");

  const { client, config, auth } = await openSession(ctx);
  const me = await client.me();

  if (ctx.json) {
    emitJsonOk(ctx, {
      apiUrl: client.baseUrl,
      tokenSource: auth.tokenSource,
      user: me.user,
      tokenKind: me.tokenKind,
      scopes: me.scopes,
      workspaces: me.workspaces,
      defaultWorkspace: config.defaultWorkspace ?? null,
      defaultProject: config.defaultProject ?? null,
    });
    return EXIT.OK;
  }

  ctx.out(`${me.user.displayName} · ${client.baseUrl}`);
  ctx.out(
    `Token: ${me.tokenKind} (from ${auth.tokenSource}) · scopes: ${me.scopes.join(", ") || "none"}`,
  );
  if (config.defaultWorkspace) {
    const scope = config.defaultProject
      ? `${config.defaultWorkspace}/${config.defaultProject}`
      : config.defaultWorkspace;
    ctx.out(`Default context: ${scope}`);
  }
  if (me.workspaces.length > 0) {
    ctx.out("");
    for (const line of workspaceLines(me.workspaces, config)) ctx.out(line);
  }
  return EXIT.OK;
}

export async function runUse(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, USE_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "use");

  const target = positionals[0];
  if (!target) throw usageError("missing target — dex use <workspace>[/<project>]");
  const parsed = parseUseTarget(target);
  if (!parsed) throw usageError(`"${target}" is not a valid <workspace>[/<project>] target`);

  const config = await readConfig(ctx.env);
  const auth = resolveAuth(config, ctx.env);

  // Validate against the API when a token is available: a typo here would silently
  // point every later command at a tenant that does not exist.
  if (auth.token) {
    const { client } = await openSession(ctx);
    const workspaces = await client.listWorkspaces();
    if (!workspaces.some((workspace) => workspace.slug === parsed.workspace)) {
      throw new CliError(
        `workspace "${parsed.workspace}" not found — available: ${
          workspaces.map((workspace) => workspace.slug).join(", ") || "none"
        }`,
        "workspace_not_found",
      );
    }
    if (parsed.project) {
      const projects = await client.listProjects(parsed.workspace);
      if (!projects.some((project) => project.slug === parsed.project)) {
        throw new CliError(
          `project "${parsed.project}" not found in ${parsed.workspace} — available: ${
            projects.map((project) => project.slug).join(", ") || "none"
          }`,
          "project_not_found",
        );
      }
    }
  }

  const next: DexConfig = { ...config, defaultWorkspace: parsed.workspace };
  next.defaultProject = parsed.project;
  const path = await writeConfig(ctx.env, next);

  if (ctx.json) {
    emitJsonOk(ctx, {
      defaultWorkspace: parsed.workspace,
      defaultProject: parsed.project ?? null,
      configPath: path,
      verified: Boolean(auth.token),
    });
    return EXIT.OK;
  }
  const scope = parsed.project ? `${parsed.workspace}/${parsed.project}` : parsed.workspace;
  ctx.out(`Default context set to ${scope}`);
  if (!auth.token) ctx.out(`Saved to ${configPath(ctx.env)} (not verified: no token yet)`);
  return EXIT.OK;
}
