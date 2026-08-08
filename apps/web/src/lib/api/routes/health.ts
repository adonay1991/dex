import { Hono } from "hono";
import { buildHealthReport } from "@/lib/health";
import { requireScope } from "../auth";
import type { ApiEnv } from "../context";
import { apiError } from "../errors";
import { findWorkspace, resolveProject } from "../resolve";

// The Health / Impact report (DESIGN §8) over HTTP. Until now it only existed on the
// page and in the weekly digest, so "what do I have to review?" could not be asked from
// a terminal — which is exactly the question you want to hand to an agent.

export const healthRoutes = new Hono<ApiEnv>();

healthRoutes.get("/health", requireScope("capture", "decisions:read"), async (c) => {
  const client = c.get("client");
  const workspaceSlug = c.req.query("workspace");
  if (!workspaceSlug) return apiError("validation_error", "workspace is required");

  const workspace = await findWorkspace(client, workspaceSlug);
  if (!workspace) return apiError("not_found", `workspace not found: ${workspaceSlug}`);

  // A project that does not exist is said out loud. Scoping silently to the whole
  // workspace would answer a question nobody asked, and an empty report would read as
  // "all clear" when it means "wrong slug".
  const projectSlug = c.req.query("project");
  let projectId: string | undefined;
  if (projectSlug) {
    const project = await resolveProject(client, workspace.id, projectSlug);
    if (!project) {
      return apiError("not_found", `project not found in ${workspace.slug}: ${projectSlug}`);
    }
    projectId = project.id;
  }

  // The report is JSON, never markdown: `healthToMarkdown` needs one of the app's
  // dictionaries, and the language of a CLI run is settled in the CLI.
  const report = await buildHealthReport(client, workspace.id, projectId);
  return Response.json(report);
});
