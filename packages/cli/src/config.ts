import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { CliError, EXIT } from "./errors";

// ~/.config/dex/config.json — the only state the CLI keeps. Written with 0600 because
// it holds an API token.

export interface DexConfig {
  apiUrl?: string;
  token?: string;
  defaultWorkspace?: string;
  defaultProject?: string;
}

export type Env = Record<string, string | undefined>;

/** The app's dev port (apps/web/package.json). 3000 would hit whatever else runs there. */
export const DEFAULT_API_URL = "http://localhost:3100";

export function configDir(env: Env): string {
  const xdg = env.XDG_CONFIG_HOME;
  return xdg && xdg.trim() !== "" ? join(xdg, "dex") : join(homedir(), ".config", "dex");
}

export function configPath(env: Env): string {
  return join(configDir(env), "config.json");
}

function pickString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export async function readConfig(env: Env): Promise<DexConfig> {
  const path = configPath(env);
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return {};
    throw new CliError(`cannot read ${path}: ${(error as Error).message}`, "config_unreadable");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CliError(
      `${path} is not valid JSON — fix it or run \`dex login\` again`,
      "config_invalid",
    );
  }
  if (typeof parsed !== "object" || parsed === null) return {};

  const source = parsed as Record<string, unknown>;
  return {
    apiUrl: pickString(source, "apiUrl"),
    token: pickString(source, "token"),
    defaultWorkspace: pickString(source, "defaultWorkspace"),
    defaultProject: pickString(source, "defaultProject"),
  };
}

export async function writeConfig(env: Env, config: DexConfig): Promise<string> {
  const dir = configDir(env);
  const path = configPath(env);
  const payload: DexConfig = {};
  if (config.apiUrl) payload.apiUrl = config.apiUrl;
  if (config.token) payload.token = config.token;
  if (config.defaultWorkspace) payload.defaultWorkspace = config.defaultWorkspace;
  if (config.defaultProject) payload.defaultProject = config.defaultProject;

  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    await chmod(path, 0o600);
  } catch (error) {
    throw new CliError(`cannot write ${path}: ${(error as Error).message}`, "config_unwritable");
  }
  return path;
}

export interface ResolvedAuth {
  apiUrl: string;
  token: string | null;
  /** Where the token came from — surfaced by `whoami`. */
  tokenSource: "env" | "config" | "none";
}

/** Env wins over the config file (DEX_TOKEN / DEX_API_URL), per the CLI contract. */
export function resolveAuth(config: DexConfig, env: Env): ResolvedAuth {
  const envToken = env.DEX_TOKEN?.trim();
  const envApiUrl = env.DEX_API_URL?.trim();
  const token = envToken || config.token || null;
  return {
    apiUrl: envApiUrl || config.apiUrl || DEFAULT_API_URL,
    token,
    tokenSource: envToken ? "env" : config.token ? "config" : "none",
  };
}

export function requireToken(auth: ResolvedAuth): string {
  if (!auth.token) {
    throw new CliError(
      "not authenticated — run `dex login --token <token>` or set DEX_TOKEN",
      "not_authenticated",
      EXIT.AUTH,
    );
  }
  return auth.token;
}
