#!/usr/bin/env bun
/**
 * Backfill: the three real casara cases (July 2026) that motivated Dex, recorded
 * retroactively with honest bitemporal data (occurred_at = when it happened,
 * recorded_at = now). Idempotent: skips decisions whose title already exists.
 *
 * Usage:
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… bun scripts/backfill-casara.ts <workspace-slug>
 * Defaults target the local stack; the workspace must already exist with ≥1 owner.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const wsSlug = process.argv[2] ?? "atlax";

if (!key) {
  console.error("SUPABASE_SERVICE_ROLE_KEY is required");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

async function fail(msg: string, error?: unknown): Promise<never> {
  console.error(msg, error ?? "");
  process.exit(1);
}

const { data: ws } = await db.from("workspace").select("id, slug").eq("slug", wsSlug).maybeSingle();
if (!ws) await fail(`workspace "${wsSlug}" not found — create it in the app first`);
const workspaceId = ws?.id as string;

const { data: owner } = await db
  .from("workspace_member")
  .select("user_id")
  .eq("workspace_id", workspaceId)
  .eq("role", "owner")
  .limit(1)
  .maybeSingle();
if (!owner) await fail("workspace has no owner");
const actorId = owner?.user_id as string;

// find-or-create the casara project
let projectId: string;
{
  const { data: existing } = await db
    .from("project")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("slug", "casara")
    .maybeSingle();
  if (existing) projectId = existing.id;
  else {
    const { data, error } = await db
      .from("project")
      .insert({ workspace_id: workspaceId, slug: "casara", name: "Casara" })
      .select("id")
      .single();
    if (error) await fail("creating project", error);
    projectId = data?.id;
  }
}

interface EventSpec {
  type: string;
  occurredAt: string;
  body?: string;
  links?: EvidenceSpec[];
}
interface EvidenceSpec {
  kind: string;
  provider?: string;
  externalRef?: string;
  urlRef?: string;
  title?: string;
  excerpt?: string;
  occurredAt?: string;
}
interface ParticipantSpec {
  displayName?: string;
  organization?: string;
  role: string;
  isOwner?: boolean;
}
interface DecisionSpec {
  key: string;
  title: string;
  type: string;
  statement?: string;
  context?: string;
  tags: string[];
  reviewBy?: string;
  events: EventSpec[];
  evidence?: EvidenceSpec[];
  participants?: ParticipantSpec[];
}

const specs: DecisionSpec[] = [
  {
    key: "drop-unique",
    title: "Drop unique(campaignId, contactId) constraint on leads",
    type: "architecture",
    statement:
      "Remove the unique(campaignId, contactId) constraint; duplicate leads per campaign are allowed at DB level.",
    context:
      'Premise at decision time: "96.5% of duplicate pairs are deliberate CRM re-sends". ' +
      "Decided in a Teams thread, never recorded. Premise later disproved (see thread).",
    tags: ["leads", "ingest", "crm"],
    events: [
      { type: "decided", occurredAt: "2026-03-04T10:00:00Z" },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-23T09:05:00Z",
        body:
          "Premise disproved: 0/554 leads across the 277 historical duplicate pairs carry the " +
          "ingest notification marker — they came from internal flows, not CRM re-sends. A verbal " +
          "same-campaign idempotency agreement with the CRM team existed and was never recorded.",
        links: [
          {
            kind: "document",
            title: "Duplicate-pairs analysis (0/554 with lead.received)",
            occurredAt: "2026-07-23T09:00:00Z",
          },
        ],
      },
      { type: "challenged", occurredAt: "2026-07-23T09:10:00Z" },
    ],
    evidence: [
      { kind: "commit", provider: "github", externalRef: "163147b" },
      {
        kind: "chat_excerpt",
        excerpt:
          "[Teams, Mar 2026] 96.5% of the duplicated pairs are deliberate re-ingestions from the " +
          "CRM side — the constraint is blocking their flows, let's drop it.",
        occurredAt: "2026-03-04T09:40:00Z",
      },
    ],
  },
  {
    key: "crm-agreement",
    title: "Same-campaign lead idempotency agreement with CRM team",
    type: "agreement",
    statement:
      "The ingest endpoint guarantees same-campaign idempotency per contact: re-sending a lead " +
      "for the same campaign reuses the existing lead (no new notification, no new task).",
    context:
      "Verbal agreement with the CRM integration team (Dec 2025). It was the ingest contract " +
      "from 62f467d (Dec 2025) until 6ceec64 (May 2026) and was never written down anywhere.",
    tags: ["crm", "ingest", "contract"],
    events: [
      { type: "decided", occurredAt: "2025-12-15T11:00:00Z" },
      {
        type: "reaffirmed",
        occurredAt: "2026-07-23T10:00:00Z",
        body: "Reaffirmed while restoring the idempotency (PR #470): the agreement stands.",
      },
    ],
    evidence: [
      {
        kind: "meeting",
        title: "CRM integration sync (verbal agreement)",
        occurredAt: "2025-12-15T11:00:00Z",
      },
    ],
    participants: [
      { isOwner: true, role: "decider" },
      { displayName: "CRM integration team", organization: "CRM vendor", role: "decider" },
    ],
  },
  {
    key: "restore-idempotency",
    title: "Restore same-campaign lead ingest idempotency",
    type: "architecture",
    statement:
      "The ingest route checks (campaign, contact) and reuses the existing lead; cross-campaign " +
      "stays unrestricted; internal flows keep plain inserts.",
    context:
      "Duplicates reported in prod (CMP-02195, 21-07). Investigation reversed the March diagnosis " +
      "and restored the contract the CRM team had relied on.",
    tags: ["leads", "ingest", "crm"],
    events: [
      { type: "decided", occurredAt: "2026-07-23T09:30:00Z" },
      {
        type: "implemented",
        occurredAt: "2026-07-23T09:57:00Z",
        body: "Deployed to pro with release v0.42.2.",
        links: [
          {
            kind: "pull_request",
            provider: "github",
            externalRef: "A360-AI-Platform/casara#470",
            urlRef: "https://github.com/A360-AI-Platform/casara/pull/470",
          },
        ],
      },
    ],
  },
  {
    key: "wave-dated-names",
    title: "Automation engine derives wave identity from dated campaign names",
    type: "architecture",
    statement:
      "NEW_SUBCAMPAIGN/NEW_CAMPAIGN dedup keys include start/end dates; a campaign per day is " +
      "considered a deliberate per-day cohort.",
    context:
      "On-the-fly design choice when dates were config constants; the clamp change (PR #424) later " +
      "made them day-dependent without anyone re-deriving the decision.",
    tags: ["automations", "campaigns"],
    events: [
      { type: "decided", occurredAt: "2026-04-10T00:00:00Z" },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-24T08:00:00Z",
        body:
          "Daily subcampaign fragmentation in pro: #2 created at midnight instead of filling #1 " +
          "(CHL_No answer); date-in-name is not a stable cohort identity.",
      },
      { type: "challenged", occurredAt: "2026-07-24T09:00:00Z" },
    ],
  },
  {
    key: "wave-identity",
    title: "One campaign per cohort; dates as attributes, not identity",
    type: "architecture",
    statement:
      "Wave identity = (predecessor, name family) among live campaigns; dates are attributes. " +
      "Unique index campaigns_wave_identity_idx enforces it.",
    context: "Fix for the daily fragmentation; expand-first migration 0021.",
    tags: ["automations", "campaigns"],
    events: [
      { type: "decided", occurredAt: "2026-07-24T10:28:00Z" },
      {
        type: "implemented",
        occurredAt: "2026-07-24T10:28:00Z",
        body: "Released as v0.42.3.",
        links: [
          {
            kind: "pull_request",
            provider: "github",
            externalRef: "A360-AI-Platform/casara#480",
            urlRef: "https://github.com/A360-AI-Platform/casara/pull/480",
          },
        ],
      },
    ],
  },
  {
    key: "campaign-day-ended-workaround",
    title: "Switch 6 pro automations from CAMPAIGN_DAY_ENDED to TASK_FINISHED",
    type: "workaround",
    reviewBy: "2026-09-01",
    statement:
      "The 6 production automations using CAMPAIGN_DAY_ENDED move to TASK_FINISHED until the " +
      "trigger emission is actually fixed.",
    context:
      "CAMPAIGN_DAY_ENDED has NEVER fired in any environment: per-task completion marks the " +
      "campaign completed before the Phase 5b sweep (which requires status=active) runs. Hot " +
      "decision during the incident of 2026-07-22; the real fix design is parked.",
    tags: ["automations", "incident"],
    events: [
      { type: "decided", occurredAt: "2026-07-22T11:45:00Z" },
      {
        type: "clarified",
        occurredAt: "2026-07-22T12:10:00Z",
        body:
          "Loose ends: PER_No answer has an unsatisfiable AND group (should be OR); " +
          "COL_Callback_NOtarget stays inactive; the 1,023 tasks of 21-07 are not retroactively processed.",
      },
    ],
    evidence: [
      {
        kind: "chat_excerpt",
        excerpt:
          "[11:42] Adonay: CAMPAIGN_DAY_ENDED never fires, in any env. Proposal: switch the 6 prod " +
          "automations to TASK_FINISHED for now. [11:44] Francisco: ok, but temporary — I want the " +
          "real fix planned.",
        occurredAt: "2026-07-22T11:44:00Z",
      },
      {
        kind: "document",
        title: "Real fix design: RPC on completion + scheduled_for-aware sweep (parked)",
        occurredAt: "2026-07-24T00:00:00Z",
      },
    ],
    participants: [
      { isOwner: true, role: "decider" },
      { displayName: "Francisco", organization: "Atlax", role: "informed" },
    ],
  },
];

const refs = new Map<string, { id: string; number: number }>();

for (const spec of specs) {
  const { data: existing } = await db
    .from("decision")
    .select("id, number")
    .eq("workspace_id", workspaceId)
    .eq("title", spec.title)
    .maybeSingle();
  if (existing) {
    refs.set(spec.key, { id: existing.id, number: existing.number });
    console.log(`= DEC-${existing.number} already exists: ${spec.title}`);
    continue;
  }

  const { data: decision, error } = await db
    .from("decision")
    .insert({
      workspace_id: workspaceId,
      project_id: projectId,
      title: spec.title,
      statement: spec.statement,
      context: spec.context,
      decision_type: spec.type,
      tags: spec.tags,
      review_by: spec.reviewBy,
      captured_via: "cli",
      created_by: actorId,
      // Every accepted decision needs a unit of work (proposal 2026-12-03, C7). These are
      // dev fixtures recorded months after the fact and the real ADO work items are not
      // on file, so the seed project keeps the default `slug` kind and each case uses its
      // own key — inventing work item numbers would pass for real ones.
      work_unit_ref: spec.key,
    })
    .select("id, number")
    .single();
  if (error) await fail(`creating "${spec.title}"`, error);
  refs.set(spec.key, { id: decision?.id, number: decision?.number });

  for (const ev of spec.events) {
    const { data: event, error: evError } = await db
      .from("decision_event")
      .insert({
        decision_id: decision?.id,
        workspace_id: workspaceId,
        event_type: ev.type,
        body: ev.body,
        occurred_at: ev.occurredAt,
        actor_kind: "user",
        actor_user_id: actorId,
      })
      .select("id")
      .single();
    if (evError) await fail(`event ${ev.type} on "${spec.title}"`, evError);

    for (const link of ev.links ?? []) {
      const { error: evidError } = await db.from("evidence").insert({
        workspace_id: workspaceId,
        decision_id: decision?.id,
        event_id: event?.id,
        kind: link.kind,
        provider: link.provider,
        external_ref: link.externalRef,
        url: link.urlRef,
        title: link.title,
        excerpt: link.excerpt,
        occurred_at: link.occurredAt,
        created_by: actorId,
      });
      if (evidError) await fail("event evidence", evidError);
    }
  }

  for (const link of spec.evidence ?? []) {
    const { error: evidError } = await db.from("evidence").insert({
      workspace_id: workspaceId,
      decision_id: decision?.id,
      kind: link.kind,
      provider: link.provider,
      external_ref: link.externalRef,
      url: link.urlRef,
      title: link.title,
      excerpt: link.excerpt,
      occurred_at: link.occurredAt,
      created_by: actorId,
    });
    if (evidError) await fail("evidence", evidError);
  }

  for (const p of spec.participants ?? []) {
    const { error: pError } = await db.from("decision_participant").insert({
      decision_id: decision?.id,
      workspace_id: workspaceId,
      user_id: p.isOwner ? actorId : null,
      display_name: p.isOwner ? null : p.displayName,
      role: p.role,
    });
    if (pError) await fail("participant", pError);
  }

  console.log(`+ DEC-${decision?.number} ${spec.title}`);
}

// Relations. Supersede mirrors the RPC (service role: relation + system event).
async function supersede(successorKey: string, predecessorKey: string, note: string) {
  const s = refs.get(successorKey);
  const p = refs.get(predecessorKey);
  if (!s || !p) return;
  const { data: existing } = await db
    .from("decision_relation")
    .select("id")
    .eq("from_decision_id", s.id)
    .eq("to_decision_id", p.id)
    .eq("relation_type", "supersedes")
    .maybeSingle();
  if (existing) return;
  const { error: relError } = await db.from("decision_relation").insert({
    workspace_id: workspaceId,
    from_decision_id: s.id,
    to_decision_id: p.id,
    relation_type: "supersedes",
    note,
    created_by: actorId,
  });
  if (relError) await fail("supersedes relation", relError);
  const { error: evError } = await db.from("decision_event").insert({
    decision_id: p.id,
    workspace_id: workspaceId,
    event_type: "superseded",
    body: note,
    payload: { superseded_by: s.id },
    actor_kind: "system",
  });
  if (evError) await fail("superseded event", evError);
  console.log(`~ DEC-${s.number} supersedes DEC-${p.number}`);
}

async function relate(fromKey: string, toKey: string, type: string, note?: string) {
  let f = refs.get(fromKey);
  let t = refs.get(toKey);
  if (!f || !t) return;
  if (type === "conflicts_with" && f.id > t.id) [f, t] = [t, f];
  const { data: existing } = await db
    .from("decision_relation")
    .select("id")
    .eq("from_decision_id", f.id)
    .eq("to_decision_id", t.id)
    .eq("relation_type", type)
    .maybeSingle();
  if (existing) return;
  const { error } = await db.from("decision_relation").insert({
    workspace_id: workspaceId,
    from_decision_id: f.id,
    to_decision_id: t.id,
    relation_type: type,
    note,
    created_by: actorId,
  });
  if (error) await fail(`${type} relation`, error);
  console.log(`~ DEC-${f.number} ${type} DEC-${t.number}`);
}

await relate(
  "drop-unique",
  "crm-agreement",
  "conflicts_with",
  "Dropping the constraint silently violated the verbal CRM agreement nobody had recorded.",
);
await supersede("restore-idempotency", "drop-unique", "Idempotency restored in PR #470.");
await relate("restore-idempotency", "crm-agreement", "depends_on");
await supersede(
  "wave-identity",
  "wave-dated-names",
  "Redesigned in PR #480: one campaign per cohort.",
);

console.log("backfill complete");
