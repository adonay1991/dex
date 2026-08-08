import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  findDexToml,
  findRepoRoot,
  parseDexToml,
  parseUseTarget,
  resolveContext,
} from "../src/context";

const created: string[] = [];

async function tempTree(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "dex-ctx-"));
  created.push(root);
  return root;
}

afterAll(async () => {
  await Promise.all(created.map((path) => rm(path, { recursive: true, force: true })));
});

describe("parseDexToml", () => {
  test("reads workspace and project", () => {
    expect(parseDexToml('workspace = "atlax"\nproject = "casara"\n')).toEqual({
      workspace: "atlax",
      project: "casara",
    });
  });

  test("ignores comments, sections and unknown keys", () => {
    const text = `# dex context
[dex]
workspace = "atlax"   # the tenant
project = 'casara'
something = "else"
`;
    expect(parseDexToml(text)).toEqual({ workspace: "atlax", project: "casara" });
  });

  test("accepts unquoted values and skips empty ones", () => {
    expect(parseDexToml('workspace = atlax\nproject = ""\n')).toEqual({ workspace: "atlax" });
  });

  test("an unparseable file yields no context instead of throwing", () => {
    expect(parseDexToml("¯\\_(ツ)_/¯")).toEqual({});
  });
});

describe("findDexToml", () => {
  test("walks up from a nested directory", async () => {
    const root = await tempTree();
    const nested = join(root, "packages", "api", "src");
    await mkdir(nested, { recursive: true });
    await writeFile(join(root, ".dex.toml"), 'workspace = "atlax"\nproject = "casara"\n');

    const found = await findDexToml(nested);
    expect(found?.path).toBe(join(root, ".dex.toml"));
    expect(found?.values).toEqual({ workspace: "atlax", project: "casara" });
  });

  test("the nearest file wins", async () => {
    const root = await tempTree();
    const inner = join(root, "inner");
    await mkdir(inner, { recursive: true });
    await writeFile(join(root, ".dex.toml"), 'workspace = "atlax"\n');
    await writeFile(join(inner, ".dex.toml"), 'workspace = "personal"\nproject = "dex"\n');

    const found = await findDexToml(inner);
    expect(found?.values).toEqual({ workspace: "personal", project: "dex" });
  });

  test("returns null when no ancestor has one", async () => {
    const root = await tempTree();
    expect(await findDexToml(root)).toBeNull();
  });
});

describe("findRepoRoot", () => {
  test("walks up to the directory holding .git", async () => {
    const root = await tempTree();
    const nested = join(root, "packages", "cli", "src");
    await mkdir(nested, { recursive: true });
    await mkdir(join(root, ".git"));

    expect(await findRepoRoot(nested)).toBe(root);
  });

  test("a worktree, where .git is a file and not a directory", async () => {
    const root = await tempTree();
    await writeFile(join(root, ".git"), "gitdir: /elsewhere/.git/worktrees/x\n");

    expect(await findRepoRoot(root)).toBe(root);
  });

  test("returns null outside any repository", async () => {
    const root = await tempTree();
    expect(await findRepoRoot(root)).toBeNull();
  });
});

describe("resolveContext", () => {
  test("explicit flags beat everything", () => {
    expect(
      resolveContext({
        explicitWorkspace: "personal",
        explicitProject: "dex",
        file: { workspace: "atlax", project: "casara" },
        config: { defaultWorkspace: "other", defaultProject: "thing" },
      }),
    ).toEqual({ workspace: "personal", project: "dex" });
  });

  test(".dex.toml beats config defaults", () => {
    expect(
      resolveContext({
        file: { workspace: "atlax", project: "casara" },
        config: { defaultWorkspace: "personal", defaultProject: "dex" },
      }),
    ).toEqual({ workspace: "atlax", project: "casara" });
  });

  test("config defaults apply when nothing else does", () => {
    expect(
      resolveContext({
        file: null,
        config: { defaultWorkspace: "atlax", defaultProject: "casara" },
      }),
    ).toEqual({ workspace: "atlax", project: "casara" });
  });

  test("the default project never leaks into a different workspace", () => {
    expect(
      resolveContext({
        file: { workspace: "atlax" },
        config: { defaultWorkspace: "personal", defaultProject: "dex" },
      }),
    ).toEqual({ workspace: "atlax" });
  });

  test("the default project applies when the file confirms the same workspace", () => {
    expect(
      resolveContext({
        file: { workspace: "atlax" },
        config: { defaultWorkspace: "atlax", defaultProject: "casara" },
      }),
    ).toEqual({ workspace: "atlax", project: "casara" });
  });

  // DEC-5: `dex ls -W atlax` from the dex repo used to fail with "project not found in
  // atlax: dex" — the flag was explicit and the file's project was inherited anyway.
  test("an explicit --workspace drops the project of a file about another one", () => {
    expect(
      resolveContext({
        explicitWorkspace: "atlax",
        file: { workspace: "personal", project: "dex" },
        config: {},
      }),
    ).toEqual({ workspace: "atlax" });
  });

  test("the file's project applies when --workspace names that same workspace", () => {
    expect(
      resolveContext({
        explicitWorkspace: "personal",
        file: { workspace: "personal", project: "dex" },
        config: {},
      }),
    ).toEqual({ workspace: "personal", project: "dex" });
  });

  test("a file with only a project still applies when nothing contradicts it", () => {
    expect(
      resolveContext({
        file: { project: "dex" },
        config: { defaultWorkspace: "personal" },
      }),
    ).toEqual({ workspace: "personal", project: "dex" });
  });

  test("--project wins over anything the file says", () => {
    expect(
      resolveContext({
        explicitWorkspace: "atlax",
        explicitProject: "casara",
        file: { workspace: "personal", project: "dex" },
        config: { defaultWorkspace: "personal", defaultProject: "dex" },
      }),
    ).toEqual({ workspace: "atlax", project: "casara" });
  });

  test("no workspace anywhere is unresolvable", () => {
    expect(resolveContext({ file: null, config: {} })).toBeNull();
    expect(resolveContext({ explicitProject: "casara", file: null, config: {} })).toBeNull();
  });
});

describe("parseUseTarget", () => {
  test("splits workspace/project", () => {
    expect(parseUseTarget("atlax/casara")).toEqual({ workspace: "atlax", project: "casara" });
    expect(parseUseTarget("atlax")).toEqual({ workspace: "atlax" });
  });

  test("rejects empty and over-nested targets", () => {
    expect(parseUseTarget("")).toBeNull();
    expect(parseUseTarget("/casara")).toBeNull();
    expect(parseUseTarget("a/b/c")).toBeNull();
  });
});
