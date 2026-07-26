#!/usr/bin/env bun
/**
 * Import existing ADR markdown files (Nygard or MADR flavored) as backdated decisions.
 * Heuristic parser: title from the first H1, status/date from front matter or a
 * `## Status` section, statement from the Decision/Decision Outcome section, context
 * from Context (+Consequences). Everything lands tagged `adr-import` for curation;
 * supersede chains between ADRs are left to the human (record them with `dex supersede`).
 *
 * Usage:
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… \
 *     bun scripts/import-adrs.ts <workspace-slug> <project-slug> <dir-with-md-files>
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const [wsSlug, projectSlug, dir] = process.argv.slice(2);

if (!key || !wsSlug || !projectSlug || !dir) {
  console.error(
    "usage: SUPABASE_SERVICE_ROLE_KEY=… bun scripts/import-adrs.ts <workspace> <project> <dir>",
  );
  process.exit(2);
}

const db = createClient(url, key, { auth: { persistSession: false } });

interface ParsedAdr {
  title: string;
  status: "decided" | "draft";
  terminalNote: string | null;
  occurredAt: string;
  statement?: string;
  context?: string;
}

function section(md: string, names: string[]): string | undefined {
  for (const name of names) {
    // `\Z` is not an anchor in JavaScript — it matches a literal "Z", which silently
    // truncated any section containing one ("We adopt Zod v4" → "We adopt") and dropped
    // the last section of a file entirely. `$(?![\s\S])` is the real end-of-string.
    const re = new RegExp(`^#{2,3}\\s+${name}\\s*$([\\s\\S]*?)(?=^#{1,3}\\s|$(?![\\s\\S]))`, "im");
    const m = re.exec(md);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return undefined;
}

/** Rejects impossible dates (2026-99-99) that would blow up the timestamptz cast later. */
function validDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return undefined;
  return iso;
}

function parseAdr(md: string, fallbackDate: Date): ParsedAdr | null {
  const titleMatch = /^#\s+(.+)$/m.exec(md);
  if (!titleMatch?.[1]) return null;
  const title = titleMatch[1]
    .replace(/^(?:ADR[-\s]?)?\d+[.:-]\s*/i, "")
    .trim()
    .slice(0, 200);

  // MADR front matter
  const fmStatus = /^status:\s*"?([\w\s-]+)"?\s*$/im.exec(md)?.[1]?.trim().toLowerCase();
  const fmDate = /^date:\s*"?(\d{4}-\d{2}-\d{2})"?\s*$/im.exec(md)?.[1];

  const statusSection = section(md, ["Status"])?.split("\n")[0]?.trim().toLowerCase();
  const rawStatus = fmStatus ?? statusSection ?? "accepted";

  let status: ParsedAdr["status"] = "decided";
  let terminalNote: string | null = null;
  if (rawStatus.startsWith("proposed") || rawStatus.startsWith("draft")) status = "draft";
  else if (
    rawStatus.startsWith("superseded") ||
    rawStatus.startsWith("deprecated") ||
    rawStatus.startsWith("rejected")
  ) {
    terminalNote = `Imported ADR status: "${rawStatus}". Record the supersede chain with dex supersede.`;
  }

  const dateInBody = /\b(\d{4}-\d{2}-\d{2})\b/.exec(md)?.[1];
  const day = validDate(fmDate) ?? validDate(dateInBody) ?? fallbackDate.toISOString().slice(0, 10);
  const occurredAt = `${day}T12:00:00Z`;

  const decision = section(md, ["Decision Outcome", "Decision"]);
  const context = section(md, ["Context and Problem Statement", "Context"]);
  const consequences = section(md, ["Consequences"]);

  return {
    title,
    status,
    terminalNote,
    occurredAt,
    statement: decision?.split("\n\n")[0]?.trim().slice(0, 2000),
    context: [context, consequences ? `Consequences:\n${consequences}` : undefined]
      .filter(Boolean)
      .join("\n\n"),
  };
}

const { data: ws } = await db.from("workspace").select("id").eq("slug", wsSlug).maybeSingle();
if (!ws) {
  console.error(`workspace "${wsSlug}" not found`);
  process.exit(1);
}
const { data: project } = await db
  .from("project")
  .select("id")
  .eq("workspace_id", ws.id)
  .eq("slug", projectSlug)
  .maybeSingle();
if (!project) {
  console.error(`project "${projectSlug}" not found`);
  process.exit(1);
}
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
for (const name of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
  const path = join(dir, name);
  const file = Bun.file(path);
  const parsed = parseAdr(await file.text(), new Date(file.lastModified));
  if (!parsed) {
    console.log(`! ${name}: no H1 title — skipped`);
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
