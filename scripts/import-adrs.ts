#!/usr/bin/env bun
/**
 * Import existing ADR markdown files (Nygard or MADR flavored, English or Spanish) as
 * backdated decisions. Heuristic parser: title from the first H1, status/date from front
 * matter, a `## Status`/`## Estado` section or a `**Estado:**` inline field, statement
 * from Decision/Decisión, context from Context/Contexto (+Consequences/Consecuencias),
 * evidence excerpt from Evidence/Evidencia. Everything lands tagged `adr-import` for
 * curation; supersede chains between ADRs are left to the human (`dex supersede`).
 *
 * Usage:
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… \
 *     bun scripts/import-adrs.ts <workspace-slug> <project-slug> <dir-with-md-files> [--work-item <id>]
 *
 * Unit of work: in a `slug` project each ADR is tied to `adr-<file name>` unless
 * --work-item is given; in an Azure DevOps project --work-item is required.
 *   bun scripts/import-adrs.ts --dry-run <dir-with-md-files>
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";

export interface ParsedAdr {
  title: string;
  status: "decided" | "draft";
  terminalNote: string | null;
  occurredAt: string;
  dateSource: "front-matter" | "body" | "file-mtime";
  statement?: string;
  context?: string;
  evidence?: string;
}

/** Folds case, accents and markdown emphasis so `**Decisión:**` and `Decision` share a key. */
function normalize(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[*_`:]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * Body of every H2/H3 section, keyed by normalized heading; first occurrence wins.
 * Splitting the document once beats a regex per heading name: it survives accents and
 * keeps the last section whole (an earlier `\Z` anchor — a literal "Z" in JavaScript —
 * truncated "We adopt Zod v4" to "We adopt" and dropped the file's last section).
 */
function sections(md: string): Map<string, string> {
  const heads: Array<{ level: number; key: string; start: number; bodyStart: number }> = [];
  for (const m of md.matchAll(/^(#{1,3})[ \t]+(.+?)[ \t]*$/gm)) {
    const start = m.index;
    heads.push({
      level: m[1]?.length ?? 1,
      key: normalize(m[2] ?? ""),
      start,
      bodyStart: start + m[0].length,
    });
  }
  const bodies = new Map<string, string>();
  for (const [i, head] of heads.entries()) {
    if (head.level === 1) continue;
    const body = md.slice(head.bodyStart, heads[i + 1]?.start ?? md.length).trim();
    if (body && !bodies.has(head.key)) bodies.set(head.key, body);
  }
  return bodies;
}

function section(bodies: Map<string, string>, ...names: string[]): string | undefined {
  for (const name of names) {
    const body = bodies.get(normalize(name));
    if (body) return body;
  }
  return undefined;
}

// Spanish ADRs carry the status as a bold inline field (`**Estado:** Aceptado`) rather
// than a `## Status` section or front matter.
const INLINE_STATUS = /^[ \t]*\*{0,2}(?:status|estado)[ \t]*:?[ \t]*\*{0,2}[ \t]*:?[ \t]*(\S.*)$/im;
const DRAFT_STATUSES = ["proposed", "draft", "propuesto", "borrador"];
const TERMINAL_STATUSES = [
  "superseded",
  "deprecated",
  "rejected",
  "sustituid",
  "reemplazad",
  "deprecad",
  "obsolet",
  "rechazad",
  "descartad",
];

/** Rejects impossible dates (2026-99-99) that would blow up the timestamptz cast later. */
function validDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return undefined;
  return iso;
}

export function parseAdr(md: string, fallbackDate: Date): ParsedAdr | null {
  const titleMatch = /^#\s+(.+)$/m.exec(md);
  if (!titleMatch?.[1]) return null;
  const title = titleMatch[1]
    .replace(/^(?:ADR[-\s]?)?\d+[.:-]\s*/i, "")
    .trim()
    .slice(0, 200);

  const bodies = sections(md);

  // normalize() folds accents, so "Decisión" is already covered by "Decision".
  const decision = section(bodies, "Decision Outcome", "Decision");
  const context = section(bodies, "Context and Problem Statement", "Context", "Contexto");
  const consequences = section(bodies, "Consequences", "Consecuencias");
  const evidence = section(bodies, "Evidence", "Evidencia");
  // An index or a README living next to the ADRs has neither — importing it would file a
  // hollow decision under DEC-n.
  if (!(decision || context)) return null;

  // MADR front matter
  const fmStatus = /^status:\s*"?([\w\s-]+)"?\s*$/im.exec(md)?.[1]?.trim();
  const fmDate = /^date:\s*"?(\d{4}-\d{2}-\d{2})"?\s*$/im.exec(md)?.[1];

  const statusSection = section(bodies, "Status", "Estado")?.split("\n")[0]?.trim();
  const rawStatus = (fmStatus ?? statusSection ?? INLINE_STATUS.exec(md)?.[1] ?? "accepted").trim();
  // "Aceptado (Sprint_20, PBI #267426)" classifies on its first word.
  const statusKey = normalize(rawStatus.split(/[(,]/)[0] ?? "");

  let status: ParsedAdr["status"] = "decided";
  let terminalNote: string | null = null;
  if (DRAFT_STATUSES.some((s) => statusKey.startsWith(s))) status = "draft";
  else if (TERMINAL_STATUSES.some((s) => statusKey.startsWith(s))) {
    terminalNote = `Imported ADR status: "${rawStatus.toLowerCase()}". Record the supersede chain with dex supersede.`;
  }

  const dateInBody = /\b(\d{4}-\d{2}-\d{2})\b/.exec(md)?.[1];
  const fromFrontMatter = validDate(fmDate);
  const fromBody = validDate(dateInBody);
  const day = fromFrontMatter ?? fromBody ?? fallbackDate.toISOString().slice(0, 10);
  let dateSource: ParsedAdr["dateSource"] = "file-mtime";
  if (fromFrontMatter) dateSource = "front-matter";
  else if (fromBody) dateSource = "body";

  return {
    title,
    status,
    terminalNote,
    occurredAt: `${day}T12:00:00Z`,
    dateSource,
    statement: decision?.split("\n\n")[0]?.trim().slice(0, 2000),
    context: [context, consequences ? `Consequences:\n${consequences}` : undefined]
      .filter(Boolean)
      .join("\n\n"),
    evidence,
  };
}

/**
 * The unit of work an imported ADR is tied to in a `slug` project: the file name, kebab-cased
 * and prefixed, so `0003-Use Postgres.md` becomes `adr-0003-use-postgres`. An ADR is its own
 * unit of work — it was written once, for one decision — and the file name is the only
 * identifier it carries. Azure DevOps projects take an explicit work item instead (see run).
 */
export function adrWorkUnit(fileName: string): string {
  const base = fileName
    .replace(/\.md$/i, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `adr-${base || "unnamed"}`.slice(0, 100).replace(/-+$/, "");
}

async function markdownFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
}

function oneLine(text: string | undefined, width = 72): string {
  if (!text) return "—";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > width ? `${flat.slice(0, width - 1)}…` : flat;
}

/** Parses the directory and prints what would be written, without touching the database. */
async function dryRun(dir: string) {
  let importable = 0;
  let skipped = 0;
  let guessedDates = 0;
  for (const name of await markdownFiles(dir)) {
    const file = Bun.file(join(dir, name));
    const parsed = parseAdr(await file.text(), new Date(file.lastModified));
    if (!parsed) {
      console.log(`! ${name}: no H1 title or no Decision/Context section — would be skipped`);
      skipped++;
      continue;
    }
    importable++;
    if (parsed.dateSource === "file-mtime") guessedDates++;
    console.log(`+ ${name}`);
    console.log(`    title      ${parsed.title}`);
    console.log(`    status     ${parsed.status}${parsed.terminalNote ? " (needs a chain)" : ""}`);
    console.log(`    decided at ${parsed.occurredAt.slice(0, 10)} (from ${parsed.dateSource})`);
    console.log(`    statement  ${oneLine(parsed.statement)}`);
    console.log(`    context    ${oneLine(parsed.context)}`);
    console.log(`    evidence   ${oneLine(parsed.evidence)}`);
  }
  console.log(`\nwould import ${importable}, would skip ${skipped}`);
  if (guessedDates > 0) {
    console.log(
      `${guessedDates} of them carry no date: they would be dated from the file mtime. ` +
        "Add a `date: YYYY-MM-DD` line to the ADR to date it properly.",
    );
  }
}

async function run(
  wsSlug: string,
  projectSlug: string,
  dir: string,
  key: string,
  workItem: string | undefined,
) {
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: ws } = await db.from("workspace").select("id").eq("slug", wsSlug).maybeSingle();
  if (!ws) {
    console.error(`workspace "${wsSlug}" not found`);
    process.exit(1);
  }
  const { data: project } = await db
    .from("project")
    .select("id, work_unit_kind")
    .eq("workspace_id", ws.id)
    .eq("slug", projectSlug)
    .maybeSingle();
  if (!project) {
    console.error(`project "${projectSlug}" not found`);
    process.exit(1);
  }
  // Every accepted decision needs a unit of work. In an Azure DevOps project there is no
  // way to guess the work item from an ADR file, so it has to be given; checking before the
  // first insert keeps a bad call from leaving half an import behind.
  if (project.work_unit_kind === "azure_devops" && !workItem) {
    console.error(
      `project "${projectSlug}" ties decisions to Azure DevOps work items: pass --work-item <id>`,
    );
    process.exit(2);
  }
  const unitFor = (fileName: string) =>
    project.work_unit_kind === "azure_devops" ? workItem : (workItem ?? adrWorkUnit(fileName));
  const { data: owner } = await db
    .from("workspace_member")
    .select("user_id")
    .eq("workspace_id", ws.id)
    .eq("role", "owner")
    .limit(1)
    .maybeSingle();
  if (!owner) {
    console.error("workspace has no owner");
    process.exit(1);
  }

  let imported = 0;
  let skipped = 0;
  for (const name of await markdownFiles(dir)) {
    const path = join(dir, name);
    const file = Bun.file(path);
    const parsed = parseAdr(await file.text(), new Date(file.lastModified));
    if (!parsed) {
      console.log(`! ${name}: no H1 title or no Decision/Context section — skipped`);
      skipped++;
      continue;
    }

    const { data: existing } = await db
      .from("decision")
      .select("id")
      .eq("workspace_id", ws.id)
      .eq("title", parsed.title)
      .maybeSingle();
    if (existing) {
      console.log(`= ${name}: "${parsed.title}" already exists`);
      skipped++;
      continue;
    }

    const { data: decision, error } = await db
      .from("decision")
      .insert({
        workspace_id: ws.id,
        project_id: project.id,
        title: parsed.title,
        statement: parsed.statement,
        context: parsed.context || undefined,
        decision_type: "architecture",
        tags: ["adr-import"],
        captured_via: "cli",
        created_by: owner.user_id,
        work_unit_ref: unitFor(name),
      })
      .select("id, number")
      .single();
    if (error) {
      console.error(`! ${name}:`, error.message);
      skipped++;
      continue;
    }

    const events: Array<{ event_type: string; occurred_at: string; body?: string }> = [
      parsed.status === "draft"
        ? { event_type: "proposed", occurred_at: parsed.occurredAt }
        : { event_type: "decided", occurred_at: parsed.occurredAt },
    ];
    if (parsed.terminalNote) {
      events.push({
        event_type: "noted",
        occurred_at: parsed.occurredAt,
        body: parsed.terminalNote,
      });
    }
    // An import that swallows errors leaves decisions with no events (status draft) while
    // reporting success — worse than failing loudly.
    let failed = false;
    for (const ev of events) {
      const { error: eventError } = await db.from("decision_event").insert({
        decision_id: decision.id,
        workspace_id: ws.id,
        ...ev,
        actor_kind: "user",
        actor_user_id: owner.user_id,
      });
      if (eventError) {
        console.error(`! ${name}: event ${ev.event_type} failed —`, eventError.message);
        failed = true;
      }
    }
    const { error: evidenceError } = await db.from("evidence").insert({
      workspace_id: ws.id,
      decision_id: decision.id,
      kind: "document",
      title: `Imported from ${name}`,
      excerpt: parsed.evidence,
      created_by: owner.user_id,
    });
    if (evidenceError) {
      console.error(`! ${name}: evidence failed —`, evidenceError.message);
      failed = true;
    }

    if (failed) {
      console.error(`! ${name}: imported incomplete as DEC-${decision.number} — review it`);
      skipped++;
      continue;
    }

    console.log(`+ DEC-${decision.number} ${parsed.title}`);
    imported++;
  }

  console.log(`imported ${imported}, skipped ${skipped}`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const isDryRun = args.includes("--dry-run");
  // --work-item takes a value: pull the pair out before reading positionals, or the id
  // would be taken for the directory.
  const workItemAt = args.indexOf("--work-item");
  const workItem = workItemAt >= 0 ? args[workItemAt + 1] : undefined;
  if (workItemAt >= 0) args.splice(workItemAt, 2);
  const positional = args.filter((a) => !a.startsWith("--"));
  const [wsSlug, projectSlug, dir] = positional;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (isDryRun) {
    // The directory is the only argument a dry run needs, with or without the slugs.
    const target = positional.at(-1);
    if (!target) {
      console.error("usage: bun scripts/import-adrs.ts --dry-run <dir>");
      process.exit(2);
    }
    await dryRun(target);
  } else {
    if (!(key && wsSlug && projectSlug && dir)) {
      console.error(
        "usage: SUPABASE_SERVICE_ROLE_KEY=… bun scripts/import-adrs.ts <workspace> <project> <dir> [--work-item <id>]\n" +
          "       bun scripts/import-adrs.ts --dry-run <dir>",
      );
      process.exit(2);
    }
    await run(wsSlug, projectSlug, dir, key, workItem);
  }
}
