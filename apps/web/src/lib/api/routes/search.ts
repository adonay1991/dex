import { formatDecisionRef } from "@dex/core";
import { Hono } from "hono";
import { requireScope } from "../auth";
import type { ApiEnv } from "../context";
import { apiError, postgrestError } from "../errors";
import { findWorkspace } from "../resolve";

export const searchRoutes = new Hono<ApiEnv>();

const SEARCH_LIMIT = 50;

searchRoutes.get("/search", requireScope("capture", "decisions:read"), async (c) => {
  const client = c.get("client");
  const workspaceSlug = c.req.query("workspace");
  const q = c.req.query("q");
  if (!workspaceSlug) return apiError("validation_error", "workspace is required");
  if (!q) return apiError("validation_error", "q is required");

  const workspace = await findWorkspace(client, workspaceSlug);
  if (!workspace) return apiError("not_found", `workspace not found: ${workspaceSlug}`);

  // search_decisions is SECURITY INVOKER: RLS (and the workspace confinement of agent
  // tokens) applies inside the function, so ranking never leaks across tenants.
  const { data, error } = await client.rpc("search_decisions", {
    p_workspace: workspace.id,
    p_q: q,
  });
  if (error) return postgrestError(error);

  const ranked = ((data as { decision_id: string; rank: number }[] | null) ?? []).slice(
    0,
    SEARCH_LIMIT,
  );
  if (ranked.length === 0) return Response.json({ results: [] });

  const { data: decisions } = await client
    .from("decision")
    .select("id, number, title, status")
    .in(
      "id",
      ranked.map((r) => r.decision_id),
    );

  const byId = new Map(
    (
      (decisions as { id: string; number: number; title: string; status: string }[] | null) ?? []
    ).map((d) => [d.id, d]),
  );

  return Response.json({
    results: ranked.flatMap((r) => {
      const decision = byId.get(r.decision_id);
      if (!decision) return [];
      return [
        {
          id: decision.id,
          ref: formatDecisionRef(decision.number),
          title: decision.title,
          status: decision.status,
          rank: r.rank,
        },
      ];
    }),
  });
});
