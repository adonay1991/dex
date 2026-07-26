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
import type { Messages } from "../i18n";
import { emitJsonOk, formatTable } from "../output";
import { VERSION } from "../version";

export const LOGIN_FLAGS = {
  ...COMMON_FLAGS,
  token: { type: "string" },
  "api-url": { type: "string" },
} as const satisfies FlagDefs;

export const USE_FLAGS = { ...COMMON_FLAGS } as const satisfies FlagDefs;

function workspaceLines(
  t: Messages,
  workspaces: { slug: string; name: string; role: string }[],
  config: DexConfig,
): string[] {
  const rows = workspaces.map((workspace) => [
    workspace.slug === config.defaultWorkspace ? `* ${workspace.slug}` : `  ${workspace.slug}`,
    workspace.name,
    workspace.role,
  ]);
  // The marker column is two spaces wide, so the header carries them too.
  return formatTable(
    [{ header: `  ${t.table.slug}` }, { header: t.table.name }, { header: t.table.role }],
    rows,
  );
}

export async function runLogin(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, LOGIN_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "login");
  if (positionals.length > 0) {
    throw usageError(ctx.t.auth.loginTakesNoArguments);
  }

  const config = await readConfig(ctx.t, ctx.env);
  const token = flagString(values, "token") ?? ctx.env.DEX_TOKEN?.trim();
  if (!token) throw usageError(ctx.t.auth.missingToken);
  if (tokenKindOf(token) === null && !ctx.json) {
    ctx.err(ctx.t.auth.unusualTokenPrefix);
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
  const path = await writeConfig(ctx.t, ctx.env, next);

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

  ctx.out(ctx.t.auth.loggedIn(client.baseUrl, me.user.displayName));
  ctx.out(ctx.t.auth.tokenLine(me.tokenKind, me.scopes.join(", ") || ctx.t.auth.noScopes));
  if (me.workspaces.length > 0) {
    ctx.out("");
    for (const line of workspaceLines(ctx.t, me.workspaces, next)) ctx.out(line);
  }
  ctx.out("");
  ctx.out(ctx.t.auth.savedTo(path));
  return EXIT.OK;
}

export async function runLogout(ctx: Ctx): Promise<number> {
  const { values } = parseCommandArgs(ctx, COMMON_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "logout");

  const config = await readConfig(ctx.t, ctx.env);
  const had = Boolean(config.token);
  const next: DexConfig = { ...config };
  next.token = undefined;
  const path = await writeConfig(ctx.t, ctx.env, next);

  if (ctx.json) {
    emitJsonOk(ctx, { configPath: path, removed: had });
    return EXIT.OK;
  }
  ctx.out(had ? ctx.t.auth.tokenRemoved(path) : ctx.t.auth.noStoredToken(path));
  if (ctx.env.DEX_TOKEN) {
    ctx.out(ctx.t.auth.envTokenStillSet);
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
    ctx.t.auth.tokenLineWithSource(
      me.tokenKind,
      auth.tokenSource,
      me.scopes.join(", ") || ctx.t.auth.noScopes,
    ),
  );
  if (config.defaultWorkspace) {
    const scope = config.defaultProject
      ? `${config.defaultWorkspace}/${config.defaultProject}`
      : config.defaultWorkspace;
    ctx.out(ctx.t.auth.defaultContext(scope));
  }
  if (me.workspaces.length > 0) {
    ctx.out("");
    for (const line of workspaceLines(ctx.t, me.workspaces, config)) ctx.out(line);
  }
  return EXIT.OK;
}

export async function runUse(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, USE_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "use");

  const target = positionals[0];
  if (!target) throw usageError(ctx.t.auth.missingUseTarget);
  const parsed = parseUseTarget(target);
  if (!parsed) throw usageError(ctx.t.auth.invalidUseTarget(target));

  const config = await readConfig(ctx.t, ctx.env);
  const auth = resolveAuth(config, ctx.env);

  // Validate against the API when a token is available: a typo here would silently
  // point every later command at a tenant that does not exist.
  if (auth.token) {
    const { client } = await openSession(ctx);
    const workspaces = await client.listWorkspaces();
    if (!workspaces.some((workspace) => workspace.slug === parsed.workspace)) {
      throw new CliError(
        ctx.t.auth.workspaceNotFound(
          parsed.workspace,
          workspaces.map((workspace) => workspace.slug).join(", ") || ctx.t.auth.noneAvailable,
        ),
        "workspace_not_found",
      );
    }
    if (parsed.project) {
      const projects = await client.listProjects(parsed.workspace);
      if (!projects.some((project) => project.slug === parsed.project)) {
        throw new CliError(
          ctx.t.auth.projectNotFound(
            parsed.project,
            parsed.workspace,
            projects.map((project) => project.slug).join(", ") || ctx.t.auth.noneAvailable,
          ),
          "project_not_found",
        );
      }
    }
  }

  const next: DexConfig = { ...config, defaultWorkspace: parsed.workspace };
  next.defaultProject = parsed.project;
  const path = await writeConfig(ctx.t, ctx.env, next);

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
  ctx.out(ctx.t.auth.defaultContextSet(scope));
  if (!auth.token) ctx.out(ctx.t.auth.savedUnverified(configPath(ctx.env)));
  return EXIT.OK;
}
