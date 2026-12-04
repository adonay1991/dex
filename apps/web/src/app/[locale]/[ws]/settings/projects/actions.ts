"use server";

import { workUnitKindSchema } from "@dex/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getRequestDictionary } from "@/i18n/server";
import { createClient } from "@/lib/supabase/server";

// Projects were only ever created as a by-product of signing up a workspace
// (app/new/actions.ts), so a second project could not exist: every decision had to be
// filed under the first one, or the owner had to open a whole workspace per project —
// which splits the DEC-n numbering, since it runs per workspace (DESIGN §3).

/** Built per request: the validation messages are read by a person, so they are translated. */
function createProjectSchema(copy: { slugFormat: string }) {
  return z.object({
    workspaceSlug: z.string().min(1),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, { error: copy.slugFormat })
      .min(2)
      .max(50),
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    workUnitKind: workUnitKindSchema.default("slug"),
  });
}

export interface CreateProjectState {
  error?: string;
}

export async function createProject(
  _prev: CreateProjectState,
  formData: FormData,
): Promise<CreateProjectState> {
  const { errors } = (await getRequestDictionary()).settings.projects;
  const parsed = createProjectSchema(errors).safeParse({
    workspaceSlug: formData.get("workspaceSlug"),
    slug: formData.get("slug"),
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    workUnitKind: formData.get("workUnitKind") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? errors.invalidInput };

  const supabase = await createClient();

  // The slug is scoped to the workspace, so the workspace has to be resolved first — and
  // resolving it through RLS is also the membership check: a non-member reads nothing.
  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", parsed.data.workspaceSlug)
    .maybeSingle();
  if (!workspace) return { error: errors.workspaceNotFound };

  const { error } = await supabase.from("project").insert({
    workspace_id: workspace.id,
    slug: parsed.data.slug,
    name: parsed.data.name,
    description: parsed.data.description ?? null,
    work_unit_kind: parsed.data.workUnitKind,
  });

  if (error) {
    // 23505 unique_violation: the slug is taken. 42501 insufficient_privilege is what RLS
    // answers a member who is not an admin — say which it is instead of the raw code.
    if (error.code === "23505") return { error: errors.slugTaken };
    if (error.code === "42501") return { error: errors.notAdmin };
    return { error: error.message };
  }

  revalidatePath("/", "layout");
  redirect(`/${parsed.data.workspaceSlug}/${parsed.data.slug}`);
}
