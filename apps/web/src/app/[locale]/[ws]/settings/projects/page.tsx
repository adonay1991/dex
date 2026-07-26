import { notFound, redirect } from "next/navigation";
import { Link } from "@/components/link";
import { SectionLabel } from "@/components/ui";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { createClient } from "@/lib/supabase/server";
import { ProjectForm } from "./project-form";

interface ProjectRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  archived_at: string | null;
  created_at: string;
}

export default async function ProjectsPage({
  params,
}: {
  params: Promise<{ locale: string; ws: string }>;
}) {
  const { locale, ws } = await params;
  if (!isLocale(locale)) notFound();
  const { settings } = await getDictionary(locale);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: workspace } = await supabase
    .from("workspace")
    .select("id, slug, name")
    .eq("slug", ws)
    .maybeSingle();
  if (!workspace) notFound();

  const { data: myMembership } = await supabase
    .from("workspace_member")
    .select("role")
    .eq("workspace_id", workspace.id)
    .eq("user_id", user.id)
    .maybeSingle();
  const myRole = (myMembership as { role: string } | null)?.role ?? "viewer";
  const isAdmin = myRole === "admin" || myRole === "owner";

  const { data: projectData } = await supabase
    .from("project")
    .select("id, slug, name, description, archived_at, created_at")
    .eq("workspace_id", workspace.id)
    .order("created_at");
  const projects = (projectData as ProjectRow[] | null) ?? [];

  // Counting per project in one query and grouping here: at this scale it beats a count
  // per row, and an empty project is worth showing as empty rather than hiding.
  const { data: decisionData } = await supabase
    .from("decision")
    .select("project_id")
    .eq("workspace_id", workspace.id);
  const filed = new Map<string, number>();
  for (const row of (decisionData as { project_id: string }[] | null) ?? []) {
    filed.set(row.project_id, (filed.get(row.project_id) ?? 0) + 1);
  }

  return (
    <div className="space-y-10">
      <section>
        <SectionLabel>{settings.projects.heading(workspace.name)}</SectionLabel>
        <ul className="border-paper-line border-b">
          {projects.map((project) => (
            <li key={project.id}>
              <Link
                href={`/${ws}/${project.slug}`}
                prefetch={false}
                className="ledger-row -mx-2 px-2 transition-colors hover:bg-paper-edge"
              >
                <span className="margin-note pt-0.5">{project.created_at.slice(0, 10)}</span>
                <span className="block min-w-0">
                  <span className="flex flex-wrap items-baseline gap-x-2.5">
                    <span className="font-mono text-docket text-ink-soft">{project.slug}</span>
                    <span className="font-display text-base leading-snug">{project.name}</span>
                    {project.archived_at ? (
                      <span className="margin-note text-ink-closed">
                        {settings.projects.archived}
                      </span>
                    ) : null}
                  </span>
                  {project.description ? (
                    <span className="mt-0.5 block text-ink-soft text-sm">
                      {project.description}
                    </span>
                  ) : null}
                  <span className="margin-note mt-0.5 block">
                    {settings.projects.filed(filed.get(project.id) ?? 0)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {isAdmin ? (
        <section>
          <SectionLabel>{settings.projects.openHeading}</SectionLabel>
          <p className="mb-4 max-w-xl text-sm text-ink-soft">{settings.projects.openIntro}</p>
          <ProjectForm workspaceSlug={workspace.slug} />
        </section>
      ) : (
        <p className="text-sm text-ink-soft">{settings.projects.readerOnly}</p>
      )}
    </div>
  );
}
