"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { error: "lowercase letters, digits and dashes" })
  .min(2)
  .max(50);

const createWorkspaceSchema = z.object({
  workspaceSlug: slugSchema,
  workspaceName: z.string().min(1).max(100),
  projectSlug: slugSchema,
  projectName: z.string().min(1).max(100),
});

export interface CreateWorkspaceState {
  error?: string;
}

export async function createWorkspace(
  _prev: CreateWorkspaceState,
  formData: FormData,
): Promise<CreateWorkspaceState> {
  const parsed = createWorkspaceSchema.safeParse({
    workspaceSlug: formData.get("workspaceSlug"),
    workspaceName: formData.get("workspaceName"),
    projectSlug: formData.get("projectSlug"),
    projectName: formData.get("projectName"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "invalid input" };

  const supabase = await createClient();
  const { data: workspaceId, error } = await supabase.rpc("create_workspace", {
    p_slug: parsed.data.workspaceSlug,
    p_name: parsed.data.workspaceName,
  });
  if (error) {
    return {
      error: error.code === "23505" ? "that workspace slug is taken" : error.message,
    };
  }

  const { error: projectError } = await supabase.from("project").insert({
    workspace_id: workspaceId,
    slug: parsed.data.projectSlug,
    name: parsed.data.projectName,
  });
  if (projectError) return { error: projectError.message };

  redirect(`/${parsed.data.workspaceSlug}/${parsed.data.projectSlug}`);
}
