import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: memberships } = await supabase
    .from("workspace_member")
    .select("workspace:workspace_id(slug)")
    .limit(1);

  const first = memberships?.[0]?.workspace as { slug: string } | null | undefined;
  redirect(first ? `/${first.slug}` : "/new");
}
