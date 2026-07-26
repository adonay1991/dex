import { DECISION_TYPES, type DecisionType } from "@dex/core";
import { type CanvasQuery, canvasHref, DEPTH_OPTIONS } from "@/components/canvas/query";
import { Link } from "@/components/link";
import { type Fmt, TYPE_BADGE } from "@/lib/format";

// Filters as index tabs on the edge of the drawer: plain links, no javascript, each one a
// pasteable view of the archive.

function Chip({
  href,
  selected,
  children,
}: {
  href: string;
  selected: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={selected ? "true" : undefined}
      className={`rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
        selected
          ? "border-stamp bg-[color-mix(in_oklab,var(--color-stamp)_10%,transparent)] text-stamp"
          : "border-paper-line text-ink-soft hover:border-stamp hover:text-stamp"
      }`}
    >
      {children}
    </Link>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="margin-note mr-1 w-14 shrink-0 text-ink-faint">{label}</span>
      {children}
    </div>
  );
}

export function CanvasToolbar({
  base,
  query,
  projects,
  focusRef,
  focusMissing,
  fmt,
}: {
  base: string;
  query: CanvasQuery;
  projects: { slug: string; name: string }[];
  /** The ref actually in force, once resolved against the archive. */
  focusRef: string | null;
  /** A `?focus=` ref that named nothing in scope — asked for, but not on the table. */
  focusMissing?: string | null;
  fmt: Fmt;
}) {
  const t = fmt.dict.canvas.toolbar;

  return (
    <section
      aria-label={t.label}
      className="mb-4 space-y-2 rounded-[2px] border border-paper-line bg-paper-edge/50 p-3"
    >
      {projects.length > 1 ? (
        <Row label={t.project}>
          <Chip href={canvasHref(base, { ...query, project: null })} selected={!query.project}>
            {t.all}
          </Chip>
          {projects.map((project) => (
            <Chip
              key={project.slug}
              href={canvasHref(base, { ...query, project: project.slug })}
              selected={query.project === project.slug}
            >
              {project.name}
            </Chip>
          ))}
        </Row>
      ) : null}

      <Row label={t.kind}>
        <Chip href={canvasHref(base, { ...query, type: null })} selected={!query.type}>
          {t.all}
        </Chip>
        {DECISION_TYPES.map((type: DecisionType) => (
          <Chip
            key={type}
            href={canvasHref(base, { ...query, type })}
            selected={query.type === type}
          >
            <span className="font-mono tracking-[0.06em]">{TYPE_BADGE[type]}</span>
          </Chip>
        ))}
      </Row>

      <Row label={t.show}>
        <Chip href={canvasHref(base, { ...query, live: !query.live })} selected={!!query.live}>
          {t.onlyWhatStands}
        </Chip>
        <Chip
          href={canvasHref(base, { ...query, unlinked: !query.unlinked })}
          selected={!!query.unlinked}
        >
          {t.includeUnlinked}
        </Chip>
      </Row>

      {focusRef ? (
        <Row label={t.focus}>
          <span className="text-[11px] text-ink-soft">
            {t.centredOn} <span className="font-mono">{focusRef}</span>
            {t.showing}
          </span>
          {DEPTH_OPTIONS.map((option) => (
            <Chip
              key={String(option.value)}
              href={canvasHref(base, { ...query, depth: option.value })}
              selected={(query.depth ?? 1) === option.value}
            >
              {t.depth[option.value]}
            </Chip>
          ))}
          <Link
            href={canvasHref(base, { ...query, focus: null })}
            prefetch={false}
            className="ml-1 text-[11px] text-ink-faint underline decoration-paper-line underline-offset-2 hover:text-stamp"
          >
            {t.clearFocus}
          </Link>
        </Row>
      ) : null}

      {/* Silently drawing a different graph when `?focus=` names nothing in scope reads as
          the canvas ignoring the request — say so instead, and offer the way out. */}
      {focusMissing ? (
        <Row label={t.focus}>
          <span role="status" className="text-[11px] text-ink-challenged">
            {t.missing(focusMissing)}
          </span>
          <Link
            href={canvasHref(base, { ...query, focus: null })}
            prefetch={false}
            className="ml-1 text-[11px] text-ink-faint underline decoration-paper-line underline-offset-2 hover:text-stamp"
          >
            {t.clear}
          </Link>
        </Row>
      ) : null}
    </section>
  );
}
