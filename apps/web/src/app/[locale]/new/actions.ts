"use server";

import { workUnitKindSchema } from "@dex/core";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getRequestDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

type Copy = Awaited<ReturnType<typeof getRequestDictionary>>["shell"]["newWorkspace"]["errors"];

/**
 * Built per request rather than at module load: every one of these messages is read by a
 * person filling in the form, so they come from the dictionary in the language the request
 * is being read in. The length bounds carry their own message too — zod's defaults are
 * English no matter what the page around them says.
 */
function createWorkspaceSchema(copy: Copy) {
  const slug = z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { error: copy.slugFormat })
    .min(2, { error: copy.slugLength })
    .max(50, { error: copy.slugLength });
  const name = z.string().min(1, { error: copy.nameLength }).max(100, { error: copy.nameLength });

  return z.object({
    workspaceSlug: slug,
    workspaceName: name,
    projectSlug: slug,
    projectName: name,
    workUnitKind: workUnitKindSchema.default("slug"),
  });
}

export interface CreateWorkspaceState {
  error?: string;
}

export async function createWorkspace(
  _prev: CreateWorkspaceState,
  formData: FormData,
): Promise<CreateWorkspaceState> {
  const copy = (await getRequestDictionary()).shell.newWorkspace.errors;
  const parsed = createWorkspaceSchema(copy).safeParse({
    workspaceSlug: formData.get("workspaceSlug"),
    workspaceName: formData.get("workspaceName"),
    projectSlug: formData.get("projectSlug"),
    projectName: formData.get("projectName"),
    workUnitKind: formData.get("workUnitKind") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? copy.invalidInput };

  const supabase = await createClient();
  const { data: workspaceId, error } = await supabase.rpc("create_workspace", {
    p_slug: parsed.data.workspaceSlug,
    p_name: parsed.data.workspaceName,
  });
  if (error) {
    return {
      error: error.code === "23505" ? copy.slugTaken : error.message,
    };
  }

  const { error: projectError } = await supabase.from("project").insert({
    workspace_id: workspaceId,
    slug: parsed.data.projectSlug,
    name: parsed.data.projectName,
    work_unit_kind: parsed.data.workUnitKind,
  });
  if (projectError) return { error: projectError.message };

  redirect(`/${parsed.data.workspaceSlug}/${parsed.data.projectSlug}`);
}
