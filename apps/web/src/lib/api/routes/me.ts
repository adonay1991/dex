import { type Context, Hono } from "hono";
import type { ApiEnv } from "../context";
import { apiError } from "../errors";
import { findWorkspace, listProjects } from "../resolve";

export const meRoutes = new Hono<ApiEnv>();

interface MembershipRow {
  workspace_id: string;
  role: string;
}

interface WorkspaceListRow {
  id: string;
  slug: string;
  name: string;
}

/**
 * Roles come from workspace_member, which only members and above can read. Seeing a
 * workspace without seeing its membership row therefore means exactly one thing —
 * the caller is a viewer — so that is the fallback.
 */
async function workspacesWithRole(c: Context<ApiEnv>) {
  const client = c.get("client");
  const [{ data: workspaces }, { data: memberships }] = await Promise.all([
    client.from("workspace").select("id, slug, name").order("name"),
    client.from("workspace_member").select("workspace_id, role").eq("user_id", c.get("userId")),
  ]);

  const roleByWorkspace = new Map(
    ((memberships as MembershipRow[] | null) ?? []).map((m) => [m.workspace_id, m.role]),
  );
  return ((workspaces as WorkspaceListRow[] | null) ?? []).map((w) => ({
    ...w,
    role: roleByWorkspace.get(w.id) ?? "viewer",
  }));
}

meRoutes.get("/me", async (c) => {
  const client = c.get("client");
  const { data: profile } = await client
    .from("user_profile")
    .select("id, display_name")
    .eq("id", c.get("userId"))
    .maybeSingle();

  const workspaces = await workspacesWithRole(c);

  return Response.json({
    user: {
      id: c.get("userId"),
      displayName: (profile as { display_name: string } | null)?.display_name ?? null,
    },
    tokenKind: c.get("tokenKind"),
    scopes: c.get("scopes"),
    workspaces,
  });
});

meRoutes.get("/workspaces", async (c) => {
  const workspaces = await workspacesWithRole(c);
  return Response.json({
    workspaces: workspaces.map(({ id, slug, name }) => ({ id, slug, name })),
  });
});

meRoutes.get("/workspaces/:ws/projects", async (c) => {
  const client = c.get("client");
  const slug = c.req.param("ws");
  const workspace = await findWorkspace(client, slug);
  if (!workspace) return apiError("not_found", `workspace not found: ${slug}`);

  const projects = await listProjects(client, workspace.id);
  return Response.json({
    projects: projects.map(({ id, slug: projectSlug, name, work_unit_kind }) => ({
      id,
      slug: projectSlug,
      name,
      workUnitKind: work_unit_kind,
    })),
  });
});
