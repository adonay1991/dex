import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { DexConfig } from "./config";

// Zero-friction project context (DESIGN §6.1): a committed `.dex.toml` makes
// `dex "…"` work with no flags inside any repo.
//
//   workspace = "atlax"
//   project = "casara"
//
// Only those two keys are read; the file is parsed by hand (no TOML dependency).

export const DEX_TOML = ".dex.toml";

export interface DexTomlValues {
  workspace?: string;
  project?: string;
}

const KEY_LINE_RE = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+)$/;

function parseValue(raw: string): string | undefined {
  const input = raw.trim();
  const quote = input[0];
  if (quote === '"' || quote === "'") {
    const end = input.indexOf(quote, 1);
    if (end < 0) return undefined;
    const value = input.slice(1, end).trim();
    return value === "" ? undefined : value;
  }
  // Unquoted: take up to a trailing comment.
  const value = (input.split("#")[0] ?? "").trim();
  return value === "" ? undefined : value;
}

export function parseDexToml(text: string): DexTomlValues {
  const out: DexTomlValues = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("[")) continue;
    const match = KEY_LINE_RE.exec(trimmed);
    if (!match) continue;
    const key = match[1];
    const value = parseValue(match[2] ?? "");
    if (value === undefined) continue;
    if (key === "workspace") out.workspace = value;
    else if (key === "project") out.project = value;
  }
  return out;
}

export interface DexTomlFile {
  path: string;
  values: DexTomlValues;
}

/** Walks up from `startDir` to the filesystem root looking for `.dex.toml`. */
export async function findDexToml(startDir: string): Promise<DexTomlFile | null> {
  let dir = resolve(startDir);
  for (;;) {
    const path = join(dir, DEX_TOML);
    try {
      const text = await readFile(path, "utf8");
      return { path, values: parseDexToml(text) };
    } catch {
      // keep walking up
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export const GIT_ENTRY = ".git";

/**
 * Walks up from `startDir` looking for the root of a git repository, the way
 * `findDexToml` looks for the file.
 *
 * In a worktree (and in a submodule) `.git` is a FILE pointing at the real directory, so
 * this asks whether the entry exists and never what kind it is.
 */
export async function findRepoRoot(startDir: string): Promise<string | null> {
  let dir = resolve(startDir);
  for (;;) {
    try {
      await stat(join(dir, GIT_ENTRY));
      return dir;
    } catch {
      // keep walking up
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * The branch checked out in the repository around `startDir`, read straight from the git
 * files (no subprocess: the CLI must not depend on a `git` binary being on PATH). In a
 * worktree `.git` is a file whose `gitdir:` line points at the real directory. Returns null
 * outside a repository and on a detached HEAD — neither names a unit of work.
 */
export async function currentBranch(startDir: string): Promise<string | null> {
  const root = await findRepoRoot(startDir);
  if (!root) return null;
  const entry = join(root, GIT_ENTRY);
  let gitDir = entry;
  try {
    const info = await stat(entry);
    if (info.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(await readFile(entry, "utf8"))?.[1]?.trim();
      if (!pointer) return null;
      gitDir = resolve(root, pointer);
    }
    const head = (await readFile(join(gitDir, "HEAD"), "utf8")).trim();
    const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head)?.[1];
    return ref ?? null;
  } catch {
    return null;
  }
}

export interface ResolveContextInput {
  explicitWorkspace?: string;
  explicitProject?: string;
  file?: DexTomlValues | null;
  config: Pick<DexConfig, "defaultWorkspace" | "defaultProject">;
}

export interface WorkspaceContext {
  workspace: string;
  project?: string;
}

/**
 * Precedence: explicit flags → `.dex.toml` → config defaults.
 *
 * An inherited project only applies when the workspace it belongs to is still the one in
 * play: pairing a workspace with a project from somewhere else would silently target the
 * wrong tenant. That holds for both sources — the config default (which was already
 * guarded) and the file (DEC-5): `dex ls -W atlax` from a repo whose `.dex.toml` says
 * `project = "dex"` asked for atlax and nothing else, so the file's project is dropped
 * instead of failing with "project not found in atlax: dex".
 *
 * A file that declares only `project` (the parser allows it) still applies when no
 * `--workspace` contradicts it.
 */
export function resolveContext(input: ResolveContextInput): WorkspaceContext | null {
  const workspace =
    input.explicitWorkspace ?? input.file?.workspace ?? input.config.defaultWorkspace;
  if (!workspace) return null;

  let project = input.explicitProject;
  if (!project && input.file?.project) {
    const fileApplies =
      !input.explicitWorkspace || input.explicitWorkspace === input.file.workspace;
    if (fileApplies) project = input.file.project;
  }
  if (!project && workspace === input.config.defaultWorkspace) {
    project = input.config.defaultProject;
  }
  return project ? { workspace, project } : { workspace };
}

/** `dex use atlax/casara` → `{ workspace: "atlax", project: "casara" }`. */
export function parseUseTarget(target: string): WorkspaceContext | null {
  const trimmed = target.trim();
  if (trimmed === "") return null;
  const parts = trimmed.split("/");
  if (parts.length > 2) return null;
  const workspace = parts[0]?.trim();
  const project = parts[1]?.trim();
  if (!workspace) return null;
  return project ? { workspace, project } : { workspace };
}
