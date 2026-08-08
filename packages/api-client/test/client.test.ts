import { describe, expect, test } from "bun:test";
import {
  DexApiError,
  DexClient,
  DexDuplicateError,
  DexNetworkError,
  normalizeBaseUrl,
} from "../src/index";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function harness(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const client = new DexClient({
    baseUrl: "https://dex.test",
    token: "dexp_test",
    fetch: async (input, init) => {
      const raw = init?.body;
      const call: Call = {
        url: input,
        method: init?.method ?? "GET",
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof raw === "string" ? JSON.parse(raw) : undefined,
      };
      calls.push(call);
      return handler(call);
    },
  });
  return { client, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("normalizeBaseUrl", () => {
  test("drops trailing slashes and a redundant /api/v1", () => {
    expect(normalizeBaseUrl("https://dex.test/")).toBe("https://dex.test");
    expect(normalizeBaseUrl("https://dex.test/api/v1")).toBe("https://dex.test");
    expect(normalizeBaseUrl("https://dex.test/api/v1/")).toBe("https://dex.test");
  });
});

describe("transport", () => {
  test("sends bearer auth and json content-type on mutations", async () => {
    const { client, calls } = harness(() => json({ decision: { ref: "DEC-1" } }, 201));
    await client.createDecision(
      { workspaceSlug: "atlax", title: "t" },
      { idempotencyKey: "key-1" },
    );

    const call = calls[0] as Call;
    expect(call.url).toBe("https://dex.test/api/v1/decisions");
    expect(call.headers.authorization).toBe("Bearer dexp_test");
    expect(call.headers["content-type"]).toBe("application/json");
    expect(call.headers["idempotency-key"]).toBe("key-1");
    expect(call.body).toEqual({ workspaceSlug: "atlax", title: "t" });
  });

  test("omits empty query params", async () => {
    const { client, calls } = harness(() => json({ decisions: [] }));
    await client.listDecisions({ workspace: "atlax", status: undefined, q: "" });
    expect(calls[0]?.url).toBe("https://dex.test/api/v1/decisions?workspace=atlax");
  });

  test("unwraps list envelopes and tolerates a missing key", async () => {
    const { client } = harness(() => json({}));
    expect(await client.listWorkspaces()).toEqual([]);
  });

  test("getDecision fills missing collections", async () => {
    const { client } = harness(() => json({ decision: { id: "1", ref: "DEC-1" } }));
    const detail = await client.getDecision("DEC-1", "atlax");
    expect(detail.events).toEqual([]);
    expect(detail.evidence).toEqual([]);
    expect(detail.relations).toEqual([]);
  });

  test("health passes the scope and fills every missing section", async () => {
    const { client, calls } = harness(() => json({ overdue: [{ number: 12 }] }));
    const report = await client.health("atlax", "casara");

    const url = new URL(calls[0]?.url as string);
    expect(url.pathname).toBe("/api/v1/health");
    expect(url.searchParams.get("workspace")).toBe("atlax");
    expect(url.searchParams.get("project")).toBe("casara");
    expect(report.overdue).toHaveLength(1);
    expect(report.conflicts).toEqual([]);
    expect(report.staleAgreements).toEqual([]);
  });

  test("health without a project asks about the whole workspace", async () => {
    const { client, calls } = harness(() => json({}));
    await client.health("atlax");
    expect(calls[0]?.url).toBe("https://dex.test/api/v1/health?workspace=atlax");
  });

  test("export returns raw text", async () => {
    const { client, calls } = harness(() => new Response('{"ref":"DEC-1"}\n'));
    const payload = await client.exportWorkspace("atlax", "markdown");
    expect(payload).toBe('{"ref":"DEC-1"}\n');
    expect(new URL(calls[0]?.url as string).searchParams.get("format")).toBe("markdown");
  });
});

describe("errors", () => {
  test("maps the {error:{code,message}} shape", async () => {
    const { client } = harness(() =>
      json({ error: { code: "not_found", message: "DEC-9 does not exist" } }, 404),
    );
    const error = (await client.getDecision("DEC-9", "atlax").catch((e) => e)) as DexApiError;
    expect(error).toBeInstanceOf(DexApiError);
    expect(error.code).toBe("not_found");
    expect(error.message).toBe("DEC-9 does not exist");
    expect(error.status).toBe(404);
  });

  test("409 duplicate_suspected becomes DexDuplicateError with the payload", async () => {
    const { client } = harness(() =>
      json(
        {
          error: { code: "duplicate_suspected", message: "similar decision" },
          duplicate: { ref: "DEC-3", id: "abc", title: "Older", url: "https://dex.test/x" },
        },
        409,
      ),
    );
    const error = (await client
      .createDecision({ workspaceSlug: "atlax", title: "t" })
      .catch((e) => e)) as DexDuplicateError;
    expect(error).toBeInstanceOf(DexDuplicateError);
    expect(error.duplicate?.ref).toBe("DEC-3");
  });

  test("falls back to a status-derived code when the body is not the contract shape", async () => {
    const { client } = harness(() => new Response("nginx said no", { status: 502 }));
    const error = (await client.me().catch((e) => e)) as DexApiError;
    expect(error.code).toBe("http_502");
    expect(error.message).toBe("nginx said no");
  });

  test("401 without a body still reports invalid_token", async () => {
    const { client } = harness(() => new Response("", { status: 401 }));
    const error = (await client.me().catch((e) => e)) as DexApiError;
    expect(error.code).toBe("invalid_token");
  });

  test("a thrown fetch becomes DexNetworkError", async () => {
    const { client } = harness(() => {
      throw new TypeError("Unable to connect");
    });
    const error = (await client.me().catch((e) => e)) as DexNetworkError;
    expect(error).toBeInstanceOf(DexNetworkError);
    expect(error.message).toContain("https://dex.test");
    expect(error.url).toBe("https://dex.test/api/v1/me");
  });

  test("a non-JSON 200 body is an invalid_response, not a crash", async () => {
    const { client } = harness(() => new Response("<html>oops</html>", { status: 200 }));
    const error = (await client.me().catch((e) => e)) as DexApiError;
    expect(error.code).toBe("invalid_response");
  });
});
