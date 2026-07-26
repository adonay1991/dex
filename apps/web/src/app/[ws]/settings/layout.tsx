import Link from "next/link";

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ ws: string }>;
}) {
  const { ws } = await params;

  return (
    <div className="mx-auto max-w-3xl p-8">
      <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
      <nav className="mt-4 flex gap-4 border-b border-neutral-800 pb-2 text-sm">
        <Link
          href={`/${ws}/settings/tokens`}
          prefetch={false}
          className="text-neutral-300 hover:text-neutral-100"
        >
          API tokens
        </Link>
        <Link
          href={`/${ws}/settings/members`}
          prefetch={false}
          className="text-neutral-300 hover:text-neutral-100"
        >
          Members
        </Link>
        <Link
          href={`/${ws}/settings/shares`}
          prefetch={false}
          className="text-neutral-300 hover:text-neutral-100"
        >
          Share links
        </Link>
      </nav>
      <div className="mt-6">{children}</div>
    </div>
  );
}
