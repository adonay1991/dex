import { parseDecisionRef, type WorkUnitKind } from "@dex/core";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

// Lookups shared by the handlers. Every one of them goes through the bridged client,
// so "not visible to this token" and "does not exist" collapse into the same null —
// which is exactly the answer the API should give.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export interface WorkspaceRow {
  id: string;
  slug: string;
  name: string;
}

export interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  work_unit_kind: WorkUnitKind;
}

export interface DecisionRow {
  id: string;
  workspace_id: string;
  project_id: string;
  number: number;
  title: string;
  statement: string | null;
  context: string | null;
  decision_type: string;
  tags: string[];
  review_by: string | null;
  status: string;
  status_changed_at: string;
  decided_at: string | null;
  merged_into_id: string | null;
  captured_via: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  work_unit_kind: WorkUnitKind | null;
  work_unit_ref: string | null;
  work_unit_verified_by: string | null;
}

export const DECISION_COLUMNS =
  "id, workspace_id, project_id, number, title, statement, context, decision_type, tags, review_by, status, status_changed_at, decided_at, merged_into_id, captured_via, created_by, created_at, updated_at, work_unit_kind, work_unit_ref, work_unit_verified_by";

export async function findWorkspace(
  client: SupabaseClient,
  slug: string,
): Promise<WorkspaceRow | null> {
  const { data } = await client
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", slug)
    .maybeSingle();
  return (data as WorkspaceRow | null) ?? null;
}

export async function listProjects(
  client: SupabaseClient,
  workspaceId: string,
): Promise<ProjectRow[]> {
  const { data } = await client
    .from("project")
    .select("id, slug, name, work_unit_kind")
    .eq("workspace_id", workspaceId)
    .is("archived_at", null)
    .order("created_at");
  return (data as ProjectRow[] | null) ?? [];
}

/**
 * Resolve the project a decision lands in. Without an explicit slug the oldest
 * non-archived project of the workspace wins — the single-project case (which is
 * every workspace at first) must not require a flag.
 */
export async function resolveProject(
  client: SupabaseClient,
  workspaceId: string,
  slug?: string,
): Promise<ProjectRow | null> {
  const projects = await listProjects(client, workspaceId);
  if (!slug) return projects[0] ?? null;
  return projects.find((p) => p.slug === slug) ?? null;
}

export interface ResolvedDecision {
  decision: DecisionRow;
  workspace: WorkspaceRow;
}

/**
 * Accepts `DEC-141` or a uuid. A ref needs a workspace (numbering is per workspace);
 * a uuid does not — it is globally unique and RLS already filters it.
 */
export async function resolveDecision(
  client: SupabaseClient,
  idOrRef: string,
  workspaceSlug?: string,
): Promise<ResolvedDecision | null> {
  let row: DecisionRow | null = null;

  if (isUuid(idOrRef)) {
    const { data } = await client
      .from("decision")
      .select(DECISION_COLUMNS)
      .eq("id", idOrRef)
      .maybeSingle();
    row = (data as DecisionRow | null) ?? null;
  } else {
    const number = parseDecisionRef(idOrRef);
    if (number === null || !workspaceSlug) return null;
    const workspace = await findWorkspace(client, workspaceSlug);
    if (!workspace) return null;
    const { data } = await client
      .from("decision")
      .select(DECISION_COLUMNS)
      .eq("workspace_id", workspace.id)
      .eq("number", number)
      .maybeSingle();
    row = (data as DecisionRow | null) ?? null;
    if (row) return { decision: row, workspace };
  }

  if (!row) return null;
  const { data: workspace } = await client
    .from("workspace")
    .select("id, slug, name")
    .eq("id", row.workspace_id)
    .maybeSingle();
  if (!workspace) return null;
  return { decision: row, workspace: workspace as WorkspaceRow };
}

/** `.in()` on long uuid lists blows past the URL limit — chunk it. */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function isPostgrestError(error: unknown): error is PostgrestError {
  return typeof error === "object" && error !== null && "message" in error && "code" in error;
}
