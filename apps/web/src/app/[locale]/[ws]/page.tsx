import { redirect } from "next/navigation";
import { Link } from "@/components/link";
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
    <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-12">
      <p className="margin-note text-ink-soft">Empty shelves</p>
      <p className="mt-2 font-display text-2xl leading-snug">No projects in this workspace.</p>
      <p className="mt-3 text-sm text-ink-soft">
        Every decision is filed under a project, so this workspace needs one before anything can be
        recorded.
      </p>
      <p className="mt-4">
        <Link
          href={`/${ws}/settings/projects`}
          prefetch={false}
          className="text-stamp underline-offset-4 hover:underline"
        >
          Open a project →
        </Link>
      </p>
    </div>
  );
}
