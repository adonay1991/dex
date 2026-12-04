import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * The unit of work rule (proposal 2026-12-03, C7) end to end through /api/v1: the API must
 * refuse an acceptance without one BEFORE writing anything, normalize what callers paste,
 * infer it from the branch, and let an agent tie its own draft to the work it came from.
 *
 * Needs the seeded local stack (`bun run db:start && bun run db:seed`). Skipped when it is
 * not reachable; with DEX_REQUIRE_DB=1 skipping is a failure, as in embeds.test.ts.
 */

// app.ts reaches the admin client, which guards itself with `server-only`: outside a React
// server bundle that import throws, so the test stands in for the bundler.
mock.module("server-only", () => ({}));

function loadLocalEnv(): void {
  try {
    const env = readFileSync(new URL("../../../../.env.local", import.meta.url).pathname, "utf8");
    for (const line of env.split("\n")) {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (match?.[1] && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
    }
  } catch {
    // no .env.local: reachable() decides what that means
  }
}
loadLocalEnv();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

async function reachable(): Promise<boolean> {
  if (!(serviceKey && process.env.SUPABASE_JWT_SECRET)) return false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: serviceKey } });
      if (res.ok) return true;
    } catch {
      // retry
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  return false;
}

const available = await reachable();
if (!available && process.env.DEX_REQUIRE_DB === "1") {
  throw new Error("DEX_REQUIRE_DB=1 but the local stack is not reachable: bun run db:start");
}

const WS = "atlax";
const PROJECT = "casara";
const tag = randomBytes(4).toString("hex");

let admin: SupabaseClient;
let api: { request: (path: string, init?: RequestInit) => Response | Promise<Response> };
let personal = "";
let agent = "";
const tokenIds: string[] = [];
let workspaceId = "";
// The Azure DevOps case gets a project of its own: switching the seeded one would leave it
// switched for every other session if this process died before afterAll.
const ADO_PROJECT = `wu-test-${tag}`;
let adoProjectId = "";

async function mintToken(kind: "personal" | "agent", userId: string, workspaceId: string) {
  const { sha256Hex } = await import("../token-crypto");
  const plaintext = `${kind === "personal" ? "dexp_" : "dexw_"}${randomBytes(24).toString("hex")}`;
  const { data, error } = await admin
    .from("api_token")
    .insert({
      user_id: userId,
      workspace_id: kind === "agent" ? workspaceId : null,
      name: `work-unit-test-${kind}-${tag}`,
      kind,
      token_prefix: plaintext.slice(0, 10),
      token_hash: sha256Hex(plaintext),
      scopes: kind === "agent" ? ["capture"] : ["decisions:read", "decisions:write"],
      expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    })
    .select("id")
    .single();
  if (error) throw error;
  tokenIds.push(data.id);
  return plaintext;
}

function call(token: string, method: string, path: string, body?: unknown) {
  return api.request(`/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function countByTitle(title: string): Promise<number> {
  const { count } = await admin
    .from("decision")
    .select("id", { count: "exact", head: true })
    .eq("title", title);
  return count ?? 0;
}

describe.skipIf(!available)("unit of work through /api/v1", () => {
  beforeAll(async () => {
    admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    ({ api } = await import("../app"));
    const { data: ws } = await admin.from("workspace").select("id").eq("slug", WS).single();
    const { data: owner } = await admin
      .from("workspace_member")
      .select("user_id")
      .eq("workspace_id", ws?.id)
      .eq("role", "owner")
      .limit(1)
      .single();
    workspaceId = ws?.id;
    const { data: adoProject, error: projectError } = await admin
      .from("project")
      .insert({
        workspace_id: workspaceId,
        slug: ADO_PROJECT,
        name: `Work unit test ${tag}`,
        work_unit_kind: "azure_devops",
      })
      .select("id")
      .single();
    if (projectError) throw projectError;
    adoProjectId = adoProject.id;
    personal = await mintToken("personal", owner?.user_id, ws?.id);
    agent = await mintToken("agent", owner?.user_id, ws?.id);
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.from("decision").delete().like("title", `%${tag}%`);
    if (adoProjectId) await admin.from("project").delete().eq("id", adoProjectId);
    if (tokenIds.length > 0) await admin.from("api_token").delete().in("id", tokenIds);
  });

  test("an acceptance without a unit of work is refused before anything is written", async () => {
    const title = `Accepted without a unit ${tag}`;
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title,
      initialStatus: "decided",
    });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toContain("needs a unit of work");
    expect(await countByTitle(title)).toBe(0);
  });

  test("a typed unit that does not fit the project is an error, not dropped", async () => {
    const title = `Badly typed unit ${tag}`;
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title,
      initialStatus: "draft",
      workUnit: "Not A Slug",
    });
    expect(res.status).toBe(422);
    expect(await countByTitle(title)).toBe(0);
  });

  test("the branch gives the unit when none is typed, and the record shows it", async () => {
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title: `Inferred from the branch ${tag}`,
      initialStatus: "decided",
      branch: "feat/leads-unique-campaign",
      workUnitVerified: true,
    });
    expect(res.status).toBe(201);
    const { decision } = (await res.json()) as {
      decision: { ref: string; status: string; workUnit: { ref: string; source: string } };
    };
    expect(decision.status).toBe("decided");
    expect(decision.workUnit.ref).toBe("leads-unique-campaign");
    expect(decision.workUnit.source).toBe("branch");

    const shown = await call(personal, "GET", `/decisions/${decision.ref}?workspace=${WS}`);
    const detail = (await shown.json()) as {
      decision: { workUnit: { kind: string; ref: string; verifiedBy: string } };
    };
    expect(detail.decision.workUnit.kind).toBe("slug");
    expect(detail.decision.workUnit.ref).toBe("leads-unique-campaign");
    expect(detail.decision.workUnit.verifiedBy).toStartWith("user:");
  });

  test("an agent ties its own draft to a unit of work without promoting it", async () => {
    const created = await call(agent, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title: `Agent capture without a unit yet ${tag}`,
    });
    expect(created.status).toBe(201);
    const { decision } = (await created.json()) as { decision: { id: string; status: string } };
    expect(decision.status).toBe("draft");

    const set = await call(agent, "PUT", `/decisions/${decision.id}/work-unit`, {
      workUnit: "leads-unique-campaign",
      workUnitVerified: true,
    });
    expect(set.status).toBe(200);

    const { data } = await admin
      .from("decision")
      .select("status, work_unit_ref, work_unit_verified_by")
      .eq("id", decision.id)
      .single();
    expect(data?.status).toBe("draft");
    expect(data?.work_unit_ref).toBe("leads-unique-campaign");
    expect(data?.work_unit_verified_by).toBe(`agent:work-unit-test-agent-${tag}`);
  });

  test("an agent cannot re-point the unit of a decision a human accepted", async () => {
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title: `Accepted by a human ${tag}`,
      initialStatus: "decided",
      workUnit: "human-unit",
    });
    expect(res.status).toBe(201);
    const { decision } = (await res.json()) as { decision: { id: string } };

    const set = await call(agent, "PUT", `/decisions/${decision.id}/work-unit`, {
      workUnit: "agent-unit",
      workUnitVerified: true,
    });
    expect(set.status).toBe(403);
    const { data } = await admin
      .from("decision")
      .select("work_unit_ref, work_unit_verified_by")
      .eq("id", decision.id)
      .single();
    expect(data?.work_unit_ref).toBe("human-unit");
    expect(data?.work_unit_verified_by).toBeNull();
  });

  test("a verification claim without a unit of work is refused", async () => {
    const title = `Verified nothing ${tag}`;
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: PROJECT,
      title,
      initialStatus: "draft",
      workUnitVerified: true,
    });
    expect(res.status).toBe(422);
    expect(await countByTitle(title)).toBe(0);
  });

  test("an Azure DevOps project normalizes what people paste", async () => {
    const res = await call(personal, "POST", "/decisions", {
      workspaceSlug: WS,
      projectSlug: ADO_PROJECT,
      title: `Tied to a pasted work item ${tag}`,
      initialStatus: "decided",
      workUnit: "AB#284996",
    });
    expect(res.status).toBe(201);
    const { data } = await admin
      .from("decision")
      .select("work_unit_kind, work_unit_ref, work_unit_verified_by")
      .eq("title", `Tied to a pasted work item ${tag}`)
      .single();
    expect(data?.work_unit_kind).toBe("azure_devops");
    expect(data?.work_unit_ref).toBe("284996");
    expect(data?.work_unit_verified_by).toBeNull();
  });
});
