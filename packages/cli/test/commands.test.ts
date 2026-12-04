import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/index";

// End-to-end coverage of the command surface with an injected transport: no network,
// no real config, no prompts. These tests pin the contract agents rely on (exit codes
// and the --json envelope).

const temp: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), prefix));
  temp.push(path);
  return path;
}

afterAll(async () => {
  await Promise.all(temp.map((path) => rm(path, { recursive: true, force: true })));
});

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
}

type Handler = (call: Call) => Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface RunOptions {
  handler?: Handler;
  env?: Record<string, string | undefined>;
  cwd?: string;
  stdin?: string;
  stdinIsTty?: boolean;
}

interface RunResult {
  code: number;
  stdout: string[];
  stderr: string[];
  out: string;
  err: string;
  calls: Call[];
}

async function runCli(args: string[], options: RunOptions = {}): Promise<RunResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const calls: Call[] = [];
  const home = options.env?.XDG_CONFIG_HOME ?? (await tempDir("dex-home-"));
  const cwd = options.cwd ?? (await tempDir("dex-cwd-"));

  const code = await run(args, {
    env: {
      XDG_CONFIG_HOME: home,
      DEX_TOKEN: "dexp_test",
      DEX_API_URL: "https://dex.test",
      // Pinned on purpose: these assertions are written against the English copy, and
      // the harness must not change meaning because of the shell that runs it.
      DEX_LANG: "en",
      ...options.env,
    },
    cwd,
    out: (line) => stdout.push(line),
    err: (line) => stderr.push(line),
    stdoutIsTty: false,
    stdinIsTty: options.stdinIsTty ?? true,
    readStdin: async () => options.stdin ?? "",
    fetchImpl: async (input, init) => {
      const rawBody = init?.body;
      const call: Call = {
        url: input,
        method: init?.method ?? "GET",
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof rawBody === "string" ? JSON.parse(rawBody) : undefined,
      };
      calls.push(call);
      if (!options.handler) throw new Error("unexpected request");
      return options.handler(call);
    },
  });

  return { code, stdout, stderr, calls, out: stdout.join("\n"), err: stderr.join("\n") };
}

interface Envelope {
  schema_version: number;
  ok: boolean;
  // Shapes vary per command; assertions below are the real contract.
  // biome-ignore lint/suspicious/noExplicitAny: arbitrary JSON payload under assertion
  data: any;
  // biome-ignore lint/suspicious/noExplicitAny: arbitrary JSON payload under assertion
  error: any;
}

/** Parses the single stdout line every `--json` command must emit. */
function parseEnvelope(result: RunResult): Envelope {
  expect(result.stdout).toHaveLength(1);
  const parsed = JSON.parse(result.stdout[0] as string) as Partial<Envelope>;
  expect(parsed.schema_version).toBe(1);
  return {
    schema_version: parsed.schema_version as number,
    ok: parsed.ok === true,
    data: parsed.data,
    error: parsed.error,
  };
}

const CREATED = {
  decision: {
    id: "11111111-2222-3333-4444-555555555555",
    number: 42,
    ref: "DEC-42",
    url: "https://dex.test/atlax/d/DEC-42",
    status: "decided",
    title: "Restore lead idempotency",
  },
};

async function repoWithContext(): Promise<string> {
  const dir = await tempDir("dex-repo-");
  await writeFile(join(dir, ".dex.toml"), 'workspace = "atlax"\nproject = "casara"\n');
  return dir;
}

/** A git repository that never got a `.dex.toml` — the DEC-4 case. */
async function repoWithoutContext(): Promise<string> {
  const dir = await tempDir("dex-bare-repo-");
  await mkdir(join(dir, ".git"));
  return dir;
}

describe("dispatch", () => {
  test("--version", async () => {
    const result = await runCli(["--version"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test("--version --json emits the envelope", async () => {
    const result = await runCli(["--version", "--json"]);
    const envelope = parseEnvelope(result);
    expect(envelope.ok).toBe(true);
    expect(typeof envelope.data.version).toBe("string");
  });

  test("no arguments prints help", async () => {
    const result = await runCli([]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("decision log CLI");
  });

  test("help for a command", async () => {
    const result = await runCli(["help", "add"]);
    expect(result.code).toBe(0);
    expect(result.out).toContain("dex add");
  });

  test("--no-input is accepted everywhere (dex never prompts)", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--no-input", "--json"], {
      handler: () => json({ decisions: [] }),
    });
    expect(result.code).toBe(0);
    expect(parseEnvelope(result).ok).toBe(true);
  });

  test("--help answers in the envelope when --json is on", async () => {
    const result = await runCli(["add", "--help", "--json"]);
    const envelope = parseEnvelope(result);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.help).toContain("dex add");
  });

  test("an unknown help topic is a usage error", async () => {
    const result = await runCli(["help", "nosuchthing", "--json"]);
    expect(result.code).toBe(2);
    expect(parseEnvelope(result).error.code).toBe("usage");
  });

  test("an unknown single word is a usage error, never a decision", async () => {
    const result = await runCli(["lst"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("unknown command: lst");
    expect(result.calls).toHaveLength(0);
  });

  test("a leading flag points at the right ordering", async () => {
    const result = await runCli(["--json", "ls"]);
    expect(result.code).toBe(2);
    expect(result.out || result.err).toContain("dex ls");
    expect(result.calls).toHaveLength(0);
  });

  test("unknown command with --json still answers in the envelope", async () => {
    const result = await runCli(["lst", "--json"]);
    expect(result.code).toBe(2);
    expect(parseEnvelope(result).error.code).toBe("usage");
  });
});

describe("add", () => {
  test("a quoted phrase is the implicit add command", async () => {
    const cwd = await repoWithContext();
    const result = await runCli(["Restore lead idempotency"], {
      cwd,
      handler: () => json(CREATED, 201),
    });

    expect(result.code).toBe(0);
    expect(result.stdout[0]).toBe("Created DEC-42 · decided · casara");
    expect(result.stdout[1]).toBe("https://dex.test/atlax/d/DEC-42");

    const call = result.calls[0] as Call;
    expect(call.method).toBe("POST");
    expect(call.url).toBe("https://dex.test/api/v1/decisions");
    expect(call.headers.authorization).toBe("Bearer dexp_test");
    expect(call.headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(call.body).toMatchObject({
      workspaceSlug: "atlax",
      projectSlug: "casara",
      title: "Restore lead idempotency",
      initialStatus: "decided",
    });
  });

  test("flags map to the create contract", async () => {
    const result = await runCli(
      [
        "add",
        "Pass automations to TASK_FINISHED",
        "-W",
        "atlax",
        "-p",
        "casara",
        "-t",
        "workaround",
        "--review-by",
        "2026-09-01",
        "--date",
        "2026-07-22",
        "-w",
        "CAMPAIGN_DAY_ENDED never fires",
        "-s",
        "Use TASK_FINISHED until the trigger is fixed",
        "--draft",
        "--tag",
        "automations",
        "--tag",
        "pro",
        "--with",
        "Francisco",
        "--link",
        "PR#480",
        "--json",
      ],
      { handler: () => json(CREATED, 201) },
    );

    const envelope = parseEnvelope(result);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.ref).toBe("DEC-42");

    const call = result.calls[0] as Call;
    expect(call.body).toEqual({
      workspaceSlug: "atlax",
      projectSlug: "casara",
      title: "Pass automations to TASK_FINISHED",
      initialStatus: "draft",
      statement: "Use TASK_FINISHED until the trigger is fixed",
      context: "CAMPAIGN_DAY_ENDED never fires",
      decisionType: "workaround",
      occurredAt: "2026-07-22T12:00:00Z",
      reviewBy: "2026-09-01",
      tags: ["automations", "pro"],
      participants: [{ displayName: "Francisco", role: "consulted" }],
      links: ["PR#480"],
    });
  });

  test("a workaround without --review-by fails before any request", async () => {
    const result = await runCli(["add", "Temporary hack", "-W", "atlax", "-t", "workaround"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("--review-by");
    expect(result.calls).toHaveLength(0);
  });

  test("an unquoted title is caught instead of silently truncated", async () => {
    const result = await runCli(["add", "Restore", "lead", "idempotency", "-W", "atlax"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("quote the whole title");
    expect(result.calls).toHaveLength(0);
  });

  test("--force skips dedupe server-side", async () => {
    const result = await runCli(["add", "Something", "-W", "atlax", "--force"], {
      handler: () => json(CREATED, 201),
    });
    expect(result.code).toBe(0);
    expect(result.calls[0]?.url).toBe("https://dex.test/api/v1/decisions?force=true");
  });

  test("409 duplicate exits 5 and points at `dex event`", async () => {
    const result = await runCli(["add", "Restore lead idempotency", "-W", "atlax"], {
      handler: () =>
        json(
          {
            error: { code: "duplicate_suspected", message: "a similar decision exists" },
            duplicate: {
              ref: "DEC-3",
              id: "abc",
              title: "Restore unique(campaign_id, contact_id)",
              url: "https://dex.test/atlax/d/DEC-3",
            },
          },
          409,
        ),
    });

    expect(result.code).toBe(5);
    expect(result.err).toContain(
      "Similar decision exists: DEC-3 Restore unique(campaign_id, contact_id)",
    );
    expect(result.err).toContain("https://dex.test/atlax/d/DEC-3");
    expect(result.err).toContain("--force");
    expect(result.err).toContain("dex event DEC-3");
    expect(result.stdout).toHaveLength(0);
  });

  test("409 duplicate in --json keeps the ref machine-readable", async () => {
    const result = await runCli(["add", "Restore lead idempotency", "-W", "atlax", "--json"], {
      handler: () =>
        json(
          {
            error: { code: "duplicate_suspected", message: "a similar decision exists" },
            duplicate: { ref: "DEC-3", id: "abc", title: "Older one", url: "https://dex.test/x" },
          },
          409,
        ),
    });

    expect(result.code).toBe(5);
    const envelope = parseEnvelope(result);
    expect(envelope.ok).toBe(false);
    expect(envelope.error.code).toBe("duplicate_suspected");
    expect(envelope.error.duplicate.ref).toBe("DEC-3");
  });
});

describe("failure modes", () => {
  test("no token exits 3", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--json"], {
      env: { DEX_TOKEN: undefined },
    });
    expect(result.code).toBe(3);
    expect(parseEnvelope(result).error.code).toBe("not_authenticated");
    expect(result.calls).toHaveLength(0);
  });

  test("an unreachable API exits 4", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--json"], {
      handler: () => {
        throw new TypeError("Unable to connect");
      },
    });
    expect(result.code).toBe(4);
    expect(parseEnvelope(result).error.code).toBe("network_error");
  });

  test("401 exits 3", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--json"], {
      handler: () => json({ error: { code: "invalid_token", message: "token not found" } }, 401),
    });
    expect(result.code).toBe(3);
    expect(parseEnvelope(result).error.code).toBe("invalid_token");
  });

  test("a 500 with a non-JSON body still produces an envelope", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--json"], {
      handler: () => new Response("upstream exploded", { status: 500 }),
    });
    expect(result.code).toBe(1);
    expect(parseEnvelope(result).error.code).toBe("http_500");
  });

  test("no workspace anywhere is a usage error that explains the three fixes", async () => {
    const result = await runCli(["ls"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("--workspace");
    expect(result.err).toContain(".dex.toml");
    expect(result.err).toContain("dex use");
  });
});

// DEC-4: inside a repository the config default is a guess, and a guess that writes is
// how DEC-26 (a decision about dex) ended up filed in atlax/casara for good.
describe("strict context for the commands that write", () => {
  /** A config with a default context, the thing strict mode refuses to fall back to. */
  async function homeWithDefault(): Promise<string> {
    const home = await tempDir("dex-default-");
    await runCli(["use", "atlax/casara"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined },
    });
    return home;
  }

  test("a write inside a repo with no .dex.toml stops instead of guessing", async () => {
    const cwd = await repoWithoutContext();
    const result = await runCli(["add", "Something worth recording"], {
      cwd,
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
    });

    expect(result.code).toBe(2);
    expect(result.err).toContain(cwd);
    expect(result.err).toContain(".dex.toml");
    expect(result.err).toContain("--workspace");
    expect(result.calls).toHaveLength(0);
  });

  test("--workspace is the way out the message points at", async () => {
    const result = await runCli(["add", "Something worth recording", "-W", "personal"], {
      cwd: await repoWithoutContext(),
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
      handler: () => json(CREATED, 201),
    });

    expect(result.code).toBe(0);
    expect(result.calls[0]?.body).toMatchObject({ workspaceSlug: "personal" });
  });

  test("so is committing a .dex.toml", async () => {
    const dir = await repoWithoutContext();
    await writeFile(join(dir, ".dex.toml"), 'workspace = "personal"\nproject = "dex"\n');
    const result = await runCli(["add", "Something worth recording"], {
      cwd: dir,
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
      handler: () => json(CREATED, 201),
    });

    expect(result.code).toBe(0);
    expect(result.calls[0]?.body).toMatchObject({ workspaceSlug: "personal", projectSlug: "dex" });
  });

  test("reading is left lenient on purpose", async () => {
    const result = await runCli(["ls", "--json"], {
      cwd: await repoWithoutContext(),
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
      handler: () => json({ decisions: [] }),
    });

    expect(result.code).toBe(0);
    expect(new URL(result.calls[0]?.url as string).searchParams.get("workspace")).toBe("atlax");
  });

  test("outside a repository the default stays comfortable", async () => {
    const result = await runCli(["add", "A loose note from home"], {
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
      handler: () => json(CREATED, 201),
    });

    expect(result.code).toBe(0);
    expect(result.calls[0]?.body).toMatchObject({ workspaceSlug: "atlax", projectSlug: "casara" });
  });

  test("a uuid carries its own context and never trips the guard", async () => {
    const result = await runCli(["consequence", CREATED.decision.id, "duplicates appeared"], {
      cwd: await repoWithoutContext(),
      env: { XDG_CONFIG_HOME: await homeWithDefault() },
      handler: () => json({ event: { id: "e1", seq: 3, eventType: "consequence_observed" } }, 201),
    });

    expect(result.code).toBe(0);
    expect(result.calls).toHaveLength(1);
  });
});

describe("read commands", () => {
  const decisions = [
    {
      id: "1",
      ref: "DEC-1",
      title: "Restore lead idempotency",
      status: "decided",
      decisionType: "architecture",
      projectSlug: "casara",
      updatedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    },
  ];

  test("ls sends the resolved context and renders a table", async () => {
    const cwd = await repoWithContext();
    const result = await runCli(["ls", "--status", "decided", "--limit", "10"], {
      cwd,
      handler: () => json({ decisions }),
    });

    expect(result.code).toBe(0);
    const url = new URL(result.calls[0]?.url as string);
    expect(url.pathname).toBe("/api/v1/decisions");
    expect(url.searchParams.get("workspace")).toBe("atlax");
    expect(url.searchParams.get("project")).toBe("casara");
    expect(url.searchParams.get("status")).toBe("decided");
    expect(url.searchParams.get("limit")).toBe("10");
    expect(result.stdout[0]).toContain("REF");
    expect(result.stdout[1]).toContain("DEC-1");
    expect(result.stdout[1]).toContain("3d");
  });

  test("ls rejects a non-numeric --limit", async () => {
    const result = await runCli(["ls", "-W", "atlax", "--limit", "many"]);
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("id prints only the URL", async () => {
    const result = await runCli(["id", "DEC-42", "-W", "atlax"], {
      handler: () => json({ decision: CREATED.decision, events: [], evidence: [], relations: [] }),
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toEqual(["https://dex.test/atlax/d/DEC-42"]);
  });

  test("id rebuilds the permalink when the API omits it", async () => {
    const result = await runCli(["id", "dec-7", "-W", "atlax"], {
      handler: () =>
        json({
          decision: { id: "x", ref: "DEC-7", number: 7, title: "t", status: "draft" },
          events: [],
          evidence: [],
          relations: [],
        }),
    });
    expect(result.stdout).toEqual(["https://dex.test/atlax/d/DEC-7"]);
  });

  test("show renders header, evidence and timeline", async () => {
    const result = await runCli(["show", "DEC-42", "-W", "atlax"], {
      handler: () =>
        json({
          decision: {
            ...CREATED.decision,
            decisionType: "architecture",
            projectSlug: "casara",
            statement: "Restore the unique index",
            reviewBy: "2026-09-01",
            tags: ["leads"],
          },
          events: [
            {
              id: "e2",
              seq: 2,
              eventType: "decided",
              body: "restored",
              occurredAt: "2026-07-23T12:00:00Z",
              recordedAt: "2026-07-23T12:00:00Z",
            },
            {
              id: "e1",
              seq: 1,
              eventType: "proposed",
              body: "drop the index",
              occurredAt: "2026-03-04T12:00:00Z",
              recordedAt: "2026-07-23T11:00:00Z",
            },
          ],
          evidence: [{ id: "v1", kind: "pull_request", externalRef: "A360/casara#470", url: null }],
          relations: [
            { relationType: "supersedes", targetRef: "DEC-12", targetTitle: "Drop the index" },
          ],
        }),
    });

    expect(result.code).toBe(0);
    expect(result.stdout[0]).toBe("DEC-42 · decided · architecture · casara");
    expect(result.out).toContain("Evidence (1)");
    expect(result.out).toContain("A360/casara#470");
    expect(result.out).toContain("supersedes → DEC-12");
    // Timeline is ordered by occurrence, not by insertion.
    const proposedAt = result.stdout.findIndex((line) => line.includes("proposed"));
    const decidedAt = result.stdout.findIndex((line) => line.includes("decided  "));
    expect(proposedAt).toBeLessThan(decidedAt);
  });

  test("show --json returns the raw detail", async () => {
    const detail = { decision: CREATED.decision, events: [], evidence: [], relations: [] };
    const result = await runCli(["show", "DEC-42", "-W", "atlax", "--json"], {
      handler: () => json(detail),
    });
    expect(parseEnvelope(result).data.decision.ref).toBe("DEC-42");
  });

  test("search requires a query", async () => {
    const result = await runCli(["search", "-W", "atlax"]);
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("search hits /search", async () => {
    const result = await runCli(["search", "lead idempotency", "-W", "atlax", "--json"], {
      handler: () => json({ results: [{ id: "1", ref: "DEC-1", title: "t", status: "decided" }] }),
    });
    const url = new URL(result.calls[0]?.url as string);
    expect(url.pathname).toBe("/api/v1/search");
    expect(url.searchParams.get("q")).toBe("lead idempotency");
    expect(parseEnvelope(result).data.results).toHaveLength(1);
  });
});

describe("write commands", () => {
  const detail = {
    decision: CREATED.decision,
    events: [],
    evidence: [],
    relations: [],
  };

  test("event resolves DEC-n to the uuid and appends", async () => {
    const result = await runCli(
      ["event", "DEC-42", "noted", "workaround still in place", "-W", "atlax"],
      {
        env: { DEX_TOKEN: "dexw_agent" },
        handler: (call) =>
          call.method === "GET"
            ? json(detail)
            : json({ event: { id: "e9", seq: 9, eventType: "noted" } }, 201),
      },
    );

    expect(result.code).toBe(0);
    expect(result.calls).toHaveLength(2);
    expect(result.calls[1]?.url).toBe(
      `https://dex.test/api/v1/decisions/${CREATED.decision.id}/events`,
    );
    expect(result.calls[1]?.body).toEqual({
      eventType: "noted",
      body: "workaround still in place",
    });
    expect(result.out).toBe("Appended noted to DEC-42 (seq 9)");
  });

  test("a uuid ref skips the lookup", async () => {
    const result = await runCli(["consequence", CREATED.decision.id, "duplicates appeared"], {
      handler: () => json({ event: { id: "e1", seq: 3, eventType: "consequence_observed" } }, 201),
    });
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]?.body).toMatchObject({ eventType: "consequence_observed" });
  });

  test("an unknown event type never reaches the API", async () => {
    const result = await runCli(["event", "DEC-42", "invented", "x"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("unknown event type");
    expect(result.calls).toHaveLength(0);
  });

  test("retracted requires --retracts", async () => {
    const result = await runCli(["event", "DEC-42", "retracted"]);
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("link validates every ref with parseEvidenceRef", async () => {
    const result = await runCli(["link", "DEC-42", "PR#470", "not-evidence", "-W", "atlax"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain('"not-evidence"');
    expect(result.calls).toHaveLength(0);
  });

  test("link posts one evidence per ref", async () => {
    const result = await runCli(["link", "DEC-42", "PR#470", "meeting:2026-07-23", "-W", "atlax"], {
      handler: (call) =>
        call.method === "GET"
          ? json(detail)
          : json({ evidence: { id: "v1", kind: "pull_request", externalRef: "#470" } }, 201),
    });
    expect(result.code).toBe(0);
    const posts = result.calls.filter((call) => call.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[0]?.body).toEqual({ ref: "PR#470" });
    expect(posts[1]?.body).toEqual({ ref: "meeting:2026-07-23" });
  });

  test("link --excerpt - reads stdin", async () => {
    const result = await runCli(["link", "DEC-42", "--excerpt", "-", "-W", "atlax"], {
      stdinIsTty: false,
      stdin: "  PO: agreed, the CRM sends the same lead twice on purpose.\n",
      handler: (call) =>
        call.method === "GET"
          ? json(detail)
          : json({ evidence: { id: "v2", kind: "chat_excerpt" } }, 201),
    });
    expect(result.code).toBe(0);
    const post = result.calls.find((call) => call.method === "POST");
    expect(post?.body).toEqual({
      excerpt: "PO: agreed, the CRM sends the same lead twice on purpose.",
    });
  });

  test("link --excerpt - refuses to hang on a TTY", async () => {
    const result = await runCli(["link", "DEC-42", "--excerpt", "-", "-W", "atlax"], {
      stdinIsTty: true,
    });
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("supersede creates the successor and relates it", async () => {
    const result = await runCli(
      ["supersede", "DEC-12", "Restore lead idempotency", "-W", "atlax"],
      {
        handler: (call) => (call.url.endsWith("/supersede") ? json({}) : json(CREATED, 201)),
      },
    );

    expect(result.code).toBe(0);
    expect(result.calls).toHaveLength(2);
    expect(result.calls[1]?.url).toBe(
      `https://dex.test/api/v1/decisions/${CREATED.decision.id}/supersede`,
    );
    expect(result.calls[1]?.body).toEqual({ predecessorRef: "DEC-12" });
    expect(result.out).toContain("DEC-42 supersedes DEC-12");
  });

  test("a failed supersede still reports the created decision", async () => {
    const result = await runCli(["supersede", "DEC-12", "New title", "-W", "atlax"], {
      handler: (call) =>
        call.url.endsWith("/supersede")
          ? json({ error: { code: "not_found", message: "DEC-12 does not exist" } }, 404)
          : json(CREATED, 201),
    });
    expect(result.code).toBe(1);
    expect(result.err).toContain("DEC-42 was created");
    expect(result.err).toContain("DEC-12 does not exist");
  });
});

describe("auth and config", () => {
  test("login validates against /me and stores a 600 config", async () => {
    const home = await tempDir("dex-login-");
    const result = await runCli(
      ["login", "--token", "dexp_real", "--api-url", "https://dex.test/"],
      {
        env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined, DEX_API_URL: undefined },
        handler: () =>
          json({
            user: { id: "u1", displayName: "Adonay" },
            tokenKind: "personal",
            scopes: ["decisions:read", "decisions:write"],
            workspaces: [{ id: "w1", slug: "atlax", name: "Atlax", role: "owner" }],
          }),
      },
    );

    expect(result.code).toBe(0);
    expect(result.calls[0]?.url).toBe("https://dex.test/api/v1/me");
    expect(result.calls[0]?.headers.authorization).toBe("Bearer dexp_real");

    const path = join(home, "dex", "config.json");
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(saved).toEqual({
      apiUrl: "https://dex.test",
      token: "dexp_real",
      defaultWorkspace: "atlax",
    });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(result.out).toContain("Logged in to https://dex.test as Adonay");
  });

  test("a stored token is used when DEX_TOKEN is absent", async () => {
    const home = await tempDir("dex-stored-");
    await runCli(["login", "--token", "dexp_stored"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined },
      handler: () =>
        json({
          user: { id: "u1", displayName: "Adonay" },
          tokenKind: "personal",
          scopes: [],
          workspaces: [{ id: "w1", slug: "atlax", name: "Atlax", role: "owner" }],
        }),
    });

    const result = await runCli(["ls", "--json"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined, DEX_API_URL: undefined },
      handler: () => json({ decisions: [] }),
    });
    expect(result.code).toBe(0);
    expect(result.calls[0]?.headers.authorization).toBe("Bearer dexp_stored");
    // The workspace came from the default saved at login.
    expect(new URL(result.calls[0]?.url as string).searchParams.get("workspace")).toBe("atlax");
  });

  test("logout removes the token but keeps the defaults", async () => {
    const home = await tempDir("dex-logout-");
    await runCli(["use", "atlax/casara"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined },
    });
    await runCli(["login", "--token", "dexp_x"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined },
      handler: () =>
        json({
          user: { id: "u", displayName: "A" },
          tokenKind: "personal",
          scopes: [],
          workspaces: [],
        }),
    });

    const result = await runCli(["logout"], {
      env: { XDG_CONFIG_HOME: home, DEX_TOKEN: undefined },
    });
    expect(result.code).toBe(0);
    const saved = JSON.parse(await readFile(join(home, "dex", "config.json"), "utf8"));
    expect(saved.token).toBeUndefined();
    expect(saved.defaultWorkspace).toBe("atlax");
    expect(saved.defaultProject).toBe("casara");
  });

  test("use verifies the workspace exists", async () => {
    const home = await tempDir("dex-use-");
    const result = await runCli(["use", "typo"], {
      env: { XDG_CONFIG_HOME: home },
      handler: () =>
        json({ workspaces: [{ id: "w", slug: "atlax", name: "Atlax", role: "owner" }] }),
    });
    expect(result.code).toBe(1);
    expect(result.err).toContain('workspace "typo" not found');
  });

  test("whoami reports identity and scopes", async () => {
    const result = await runCli(["whoami", "--json"], {
      handler: () =>
        json({
          user: { id: "u1", displayName: "Adonay" },
          tokenKind: "agent",
          scopes: ["capture"],
          workspaces: [],
        }),
    });
    const envelope = parseEnvelope(result);
    expect(envelope.data.tokenKind).toBe("agent");
    expect(envelope.data.tokenSource).toBe("env");
  });
});

describe("health", () => {
  const row = (number: number, title: string, extra: Record<string, unknown> = {}) => ({
    id: `id-${number}`,
    number,
    title,
    status: "decided",
    decisionType: "architecture",
    reviewBy: null,
    ...extra,
  });

  const REPORT = {
    overdue: [
      row(12, "Pass automations to TASK_FINISHED", {
        decisionType: "workaround",
        reviewBy: "2026-07-01",
      }),
    ],
    challenged: [row(3, "Restore lead idempotency", { status: "challenged", ageDays: 12 })],
    consequences: [],
    noEvidence: [row(7, "Adopt Supabase as the platform")],
    conflicts: [
      { a: row(3, "Restore lead idempotency"), b: row(9, "Drop the index"), note: "same table" },
    ],
    staleAgreements: [],
  };

  const EMPTY = {
    overdue: [],
    challenged: [],
    consequences: [],
    noEvidence: [],
    conflicts: [],
    staleAgreements: [],
  };

  test("one section per non-empty category, in the ls table format", async () => {
    const result = await runCli(["health", "-W", "atlax"], { handler: () => json(REPORT) });

    expect(result.code).toBe(0);
    expect(new URL(result.calls[0]?.url as string).pathname).toBe("/api/v1/health");
    expect(result.out).toContain("Workarounds past their review date (1)");
    expect(result.out).toContain("DEC-12");
    expect(result.out).toContain("2026-07-01");
    expect(result.out).toContain("Challenged, awaiting resolution (1)");
    expect(result.out).toContain("12d");
    expect(result.out).toContain("Decided without evidence (1)");
    expect(result.out).toContain("DEC-3 ⇄ DEC-9");
    expect(result.out).toContain("same table");
    // Empty categories are omitted, not printed as a heading with nothing under it.
    expect(result.out).not.toContain("Consequences observed");
    expect(result.out).not.toContain("Agreements not revalidated");
  });

  test("the resolved context scopes the request", async () => {
    const result = await runCli(["health"], {
      cwd: await repoWithContext(),
      handler: () => json(EMPTY),
    });

    const url = new URL(result.calls[0]?.url as string);
    expect(url.searchParams.get("workspace")).toBe("atlax");
    expect(url.searchParams.get("project")).toBe("casara");
  });

  test("an empty report says so instead of printing nothing", async () => {
    const result = await runCli(["health", "-W", "atlax"], { handler: () => json(EMPTY) });
    expect(result.code).toBe(0);
    expect(result.stdout).toEqual(["Nothing pending."]);
  });

  test("--json returns the whole report in the envelope", async () => {
    const result = await runCli(["health", "-W", "atlax", "-p", "casara", "--json"], {
      handler: () => json(REPORT),
    });

    const envelope = parseEnvelope(result);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.workspace).toBe("atlax");
    expect(envelope.data.project).toBe("casara");
    expect(envelope.data.report.overdue).toHaveLength(1);
    expect(envelope.data.report.conflicts[0].a.number).toBe(3);
  });

  test("a stray argument is read as a mistyped --project", async () => {
    const result = await runCli(["health", "casara", "-W", "atlax"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("-p casara");
    expect(result.calls).toHaveLength(0);
  });
});

describe("export", () => {
  test("streams to stdout by default", async () => {
    const result = await runCli(["export", "-W", "atlax"], {
      handler: () => new Response('{"ref":"DEC-1"}\n', { status: 200 }),
    });
    expect(result.code).toBe(0);
    expect(result.out).toBe('{"ref":"DEC-1"}');
    expect(new URL(result.calls[0]?.url as string).searchParams.get("format")).toBe("jsonl");
  });

  test("writes to a file with -o", async () => {
    const dir = await tempDir("dex-export-");
    const target = join(dir, "dump.md");
    const result = await runCli(["export", "-W", "atlax", "--format", "markdown", "-o", target], {
      handler: () => new Response("# DEC-1\n", { status: 200 }),
    });
    expect(result.code).toBe(0);
    expect(await readFile(target, "utf8")).toBe("# DEC-1\n");
  });

  test("rejects an unknown format before calling the API", async () => {
    const result = await runCli(["export", "-W", "atlax", "--format", "pdf"]);
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });
});

describe("unit of work", () => {
  /** A repo with context whose HEAD points at `branch`; `worktree` makes `.git` a file. */
  async function repoOnBranch(branch: string, worktree = false): Promise<string> {
    const dir = await repoWithContext();
    if (worktree) {
      const gitDir = await tempDir("dex-gitdir-");
      await writeFile(join(gitDir, "HEAD"), `ref: refs/heads/${branch}\n`);
      await writeFile(join(dir, ".git"), `gitdir: ${gitDir}\n`);
    } else {
      await mkdir(join(dir, ".git"));
      await writeFile(join(dir, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
    }
    return dir;
  }

  test("without --unit the current branch travels for the server to infer from", async () => {
    const cwd = await repoOnBranch("feat/284996-login-rate-limit");
    const result = await runCli(["Rate limit the login"], {
      cwd,
      handler: () => json(CREATED, 201),
    });
    expect(result.code).toBe(0);
    expect(result.calls[0]?.body).toMatchObject({ branch: "feat/284996-login-rate-limit" });
    expect(result.calls[0]?.body?.workUnit).toBeUndefined();
  });

  test("dex add says which unit it got from the branch", async () => {
    const cwd = await repoOnBranch("feat/284996-login-rate-limit");
    const created = {
      decision: {
        ...CREATED.decision,
        workUnit: { kind: "azure_devops", ref: "284996", source: "branch" },
      },
    };
    const result = await runCli(["Rate limit the login"], {
      cwd,
      handler: () => json(created, 201),
    });
    expect(result.code).toBe(0);
    expect(result.stdout[2]).toBe(
      "unit of work: 284996 (from branch feat/284996-login-rate-limit; pass --unit to change it)",
    );
  });

  test("dex add says a typed unit was taken as typed", async () => {
    const cwd = await repoWithContext();
    const created = {
      decision: { ...CREATED.decision, workUnit: { kind: "slug", ref: "login", source: "typed" } },
    };
    const result = await runCli(["Rate limit the login", "-u", "login"], {
      cwd,
      handler: () => json(created, 201),
    });
    expect(result.stdout[2]).toBe("unit of work: login (as typed)");
  });

  test("dex add warns when the decision got no unit of work, and --json carries it", async () => {
    const cwd = await repoWithContext();
    const draft = {
      decision: { ...CREATED.decision, status: "draft", workUnit: null },
    };
    const text = await runCli(["Rate limit the login", "--draft"], {
      cwd,
      handler: () => json(draft, 201),
    });
    expect(text.stdout[2]).toBe("no unit of work: it stays a draft until `dex unit DEC-42 <unit>`");

    const asJson = await runCli(["Rate limit the login", "--draft", "--json"], {
      cwd,
      handler: () => json(draft, 201),
    });
    expect(parseEnvelope(asJson).data.workUnit).toBeNull();
  });

  test("the branch is read through a worktree's .git file too", async () => {
    const cwd = await repoOnBranch("feat/diseno-ticket-centrico", true);
    const result = await runCli(["Rate limit the login"], {
      cwd,
      handler: () => json(CREATED, 201),
    });
    expect(result.calls[0]?.body).toMatchObject({ branch: "feat/diseno-ticket-centrico" });
  });

  test("--unit wins over the branch and --unit-verified goes with it", async () => {
    const cwd = await repoOnBranch("feat/something-else");
    const result = await runCli(["Rate limit the login", "-u", "AB#284996", "--unit-verified"], {
      cwd,
      handler: () => json(CREATED, 201),
    });
    expect(result.code).toBe(0);
    const body = result.calls[0]?.body;
    expect(body).toMatchObject({ workUnit: "AB#284996", workUnitVerified: true });
    expect(body?.branch).toBeUndefined();
  });

  test("--unit-verified without --unit is a usage error and sends nothing", async () => {
    const cwd = await repoWithContext();
    const result = await runCli(["Rate limit the login", "--unit-verified"], { cwd });
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("a refused acceptance surfaces the server's reason", async () => {
    const cwd = await repoWithContext();
    const result = await runCli(["Rate limit the login", "--json"], {
      cwd,
      handler: () =>
        json(
          {
            error: {
              code: "validation_error",
              message: "an accepted decision needs a unit of work: pass …",
            },
          },
          422,
        ),
    });
    expect(result.code).toBe(1);
    expect(parseEnvelope(result).error.message).toContain("needs a unit of work");
  });

  test("dex unit ties a decision to its unit of work", async () => {
    const result = await runCli(["unit", "dec-7", "284996", "--verified", "-W", "atlax"], {
      handler: () => json({ workUnit: { kind: "azure_devops", ref: "284996", verified: true } }),
    });
    expect(result.code).toBe(0);
    expect(result.out).toBe("DEC-7 is tied to 284996 (verified)");
    const call = result.calls[0] as Call;
    expect(call.method).toBe("PUT");
    expect(call.url).toBe("https://dex.test/api/v1/decisions/DEC-7/work-unit?workspace=atlax");
    expect(call.body).toEqual({ workUnit: "284996", workUnitVerified: true });
  });

  test("dex unit needs both the decision and the unit", async () => {
    const result = await runCli(["unit", "DEC-7", "-W", "atlax"]);
    expect(result.code).toBe(2);
    expect(result.calls).toHaveLength(0);
  });

  test("dex show prints the unit of work and whether anyone checked it", async () => {
    const result = await runCli(["show", "DEC-7", "-W", "atlax"], {
      handler: () =>
        json({
          decision: {
            id: "11111111-2222-3333-4444-555555555555",
            ref: "DEC-7",
            title: "Rate limit the login",
            status: "decided",
            workUnit: { kind: "slug", ref: "login-rate-limit", verifiedBy: null },
          },
          events: [],
          evidence: [],
          relations: [],
        }),
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain("unit of work: login-rate-limit (not verified)");
  });
});
