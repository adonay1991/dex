import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function WorkspaceHome({ params }: { params: Promise<{ ws: string }> }) {
  const { ws } = await params;
  const supabase = await createClient();

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) redirect("/");

  const { data: firstProject } = await supabase
    .from("project")
    .select("slug")
    .eq("workspace_id", workspace.id)
    .is("archived_at", null)
    .order("created_at")
    .limit(1)
    .maybeSingle();

  if (firstProject) redirect(`/${ws}/${firstProject.slug}`);

  return (
    <div className="flex min-h-full items-center justify-center p-8 text-sm text-neutral-400">
      No projects yet — create one from Settings.
    </div>
  );
}
