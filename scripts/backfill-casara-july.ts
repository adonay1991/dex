#!/usr/bin/env bun
/**
 * Backfill: the 19 decisions casara actually took between 2026-06-27 and 2026-07-27 and
 * that were never recorded anywhere — no ADR was written in that month, across 86 merged
 * PRs. Each one was verified against the repo before being written here: the commit
 * exists, the date is git's rather than the report's, and the file it cites says what it
 * is quoted as saying.
 *
 * Bitemporal and honest, like the seed: `occurred_at` is when it happened, `recorded_at`
 * is now. Where only the day is known the time is T00:00:00Z, which reads as approximate.
 *
 * Three entries carry a `review_by` that is ALREADY PAST, on purpose: their exit condition
 * ("after the cold deploy") came and went on 2026-07-16 and nobody revisited them. A
 * register that dated them comfortably in the future would be lying on its first day.
 *
 * Idempotent: skips decisions whose title already exists.
 *
 * Usage:
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… bun scripts/backfill-casara-july.ts <workspace-slug>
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
    key: "tasks-scheduled-for-default-window",
    title: "Default the Task Queue to a 30-day scheduled_for window with a three-state filter",
    type: "product",
    statement:
      "The Task Queue filters on scheduled_for with a server-computed lower bound of today minus 30 days floored to UTC midnight, applied to the list, the status-count cards (RPC get_task_status_counts_filtered) and the CSV export; the filter is three-state — absent param means the default, the `all` sentinel means no lower bound, an ISO value means an explicit bound — and tasks with scheduled_for IS NULL are excluded whenever a bound is active.",
    context:
      'The Task Queue had no scheduled_for filter and every load scanned the whole filtered set. A default window bounds the query cost but hides data by design, so the default had to be visible and reversible: it renders as a non-removable indicator while an explicit value renders as a removable pill. The first shape — "Clear Filters" simply deleting the param — was discarded because deleting the param re-applied the default and the date snapped back; hence the `all` sentinel as the only way to see every date. The bound is floored to UTC midnight rather than recomputed per request so the value is deterministic within a day and a boundary task does not flicker across pages. Decided in-flight while implementing the filter: the rationale lives only in code comments and commit bodies, with no ADR and no work item — the PR attribution in the source report could not be confirmed beyond #400/#401.',
    tags: ["tasks", "app", "performance", "ux", "filters"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-06-29T11:57:14Z",
        body: "Three-state scheduled_for filter with a 30-day server-computed default, scoping list, count cards and export in one go (commit 8a50036).",
      },
      {
        type: "implemented",
        occurredAt: "2026-06-29T14:52:00Z",
        body: "Merged as PR #400, carrying migration 0007 which extends get_task_status_counts_filtered with p_scheduled_from/p_scheduled_to so the cards honour the window.",
      },
      {
        type: "clarified",
        occurredAt: "2026-06-30T06:10:41Z",
        body: 'Clearing the input deleted the URL param, which re-applied the default and made the date snap back. The `all` sentinel was introduced as the explicit "no lower bound" state, with the input showing "(all dates)" and Clear Filters still restoring the 30-day default (PR #401).',
      },
      {
        type: "clarified",
        occurredAt: "2026-06-30T06:16:57Z",
        body: 'Judgment-day nits on PR #401: the JSDoc still claimed the value was "always a non-empty ISO value", which stopped being true once show-all sets it to "". The three states were documented in the code (commit b816bd8).',
      },
      {
        type: "reaffirmed",
        occurredAt: "2026-07-06T19:47:03Z",
        body: "The task-counts RPC was rewritten with dynamic SQL in migration 0018 for unrelated performance reasons; the p_scheduled_from/p_scheduled_to contract was carried over unchanged, so the window survives the rewrite.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "8a50036",
        title: "feat(tasks): add scheduled_for range filter with 30-day default",
        excerpt:
          'The lower bound defaults to the last 30 days (server-computed, floored to UTC midnight) and scopes the task list, the status-count cards and the CSV export. "Clear Filters" re-applies the default rather than clearing it.',
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "1670c14",
        title: "fix(tasks): align scheduled filter row and let it clear to show all dates",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "b816bd8",
        title: "docs(tasks): correct scheduledFrom three-state comments",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#400",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/400",
        title: "feat/app-task-queue-scheduled-filter",
        occurredAt: "2026-06-29T14:52:00Z",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#401",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/401",
        title: "fix/app-task-queue-scheduled-filter-ux",
        occurredAt: "2026-06-30T06:21:34Z",
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0007_task_status_counts_scheduled_for_range.sql",
      },
      {
        kind: "document",
        title:
          "apps/app/src/app/[locale]/(dashboard)/tasks/page.tsx:77-87 — three-state resolution",
        excerpt:
          '"Scheduled from" has three states: the URL omits it (default → last 30 days), it carries the "all" sentinel (user cleared the input → no lower bound, show every date), or it carries an explicit ISO date.',
      },
    ],
  },
  {
    key: "restrictions-deferred-model",
    title: "Restrictions model: counted deferral queue, root-tree cap and a single ISO week in UTC",
    type: "product",
    statement:
      "`deferred` is a counted queue — one automation_deferred_executions row per weekly-cap hit, drainable from Monday 04:00 UTC, TTL 4 weeks, at most 3 re-deferrals and a level-triggered alert above 10 pending rows; the parent cap counts the contact's TASKS across the whole root_campaign_id tree, manual ones included, against campaigns.max_tasks_per_contact; the restriction week is the ISO week starting Monday 00:00 UTC for every market; «Límite alcanzado» fires once forever per (scope, source, contact); and post_actions_fired stays as a legacy enum value — only ADD VALUE 'deferred', never DROP VALUE.",
    context:
      "Fravi's functional document sold the redesign as reduced effort. Checking every premise against the real code turned it into a T2 epic (schema + data flow + shared contracts + destructive migrations): ADO Feature 267417 under Epic 259543, 8 PBIs 273903-273910 and 27 tasks, all in Sprint_22. Alternatives discarded, one per open product question: counting executions per queue entry instead of one row per hit; a local week per country instead of a single UTC week; re-firing «Límite alcanzado» on each subsequent event instead of once forever. DROP VALUE on post_actions_fired was rejected to keep the historical audit rows readable (~869 in pro). The next morning's audit refuted two premises of the analysis — withAdvisoryLock is a passthrough because Hyperdrive does not support pg_advisory_xact_lock, and the automation tables did go through real pre-squash migrations rather than db:push — which re-scoped Pre-work B but left the functional model standing. The whole rationale lives in nahuali and in ADO comments; the canonical analysis document is internal and deliberately never committed.",
    tags: ["automations", "restrictions", "campaigns", "db", "epic-267417"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-02T07:38:45Z",
        body: "Eight product decisions closed after verifying the functional document line by line against the code, and the work structured in ADO as Feature 267417 with 8 PBIs (273903-273910).",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-02T07:58:52Z",
        body: "Audit of the analysis refuted two premises (withAdvisoryLock does not serialize; the automation tables were versioned pre-squash) and confirmed the gaps: no app-stop mechanism for the cold deploy, a third campaign-creation surface, isoWeekKey not exported, and the exhaustive COMPATIBILITY record as a TS guardrail for adding 'Restrictions'.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-03T15:05:57Z",
        body: "Migrations 0009 (execution counting + 'deferred' enum value), 0010 (campaigns.max_tasks_per_contact), 0011 (automation_deferred_executions) and 0012 (limit firings + Restrictions scheduler) all landed on 2026-07-03 through PRs #407, #408, #409 and #410.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-06T07:08:13Z",
        body: "End-to-end verification in dev against the deployed scheduler, not a hand-invoked engine: a crossed MAX_TOTAL produced decision=restricted plus one firing mark and a fan-out that created a real active campaign on the next tick, a second event did not re-fire, and two weekly-cap hits produced two independent queue rows draining Monday 04:00.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-16T12:01:18Z",
        body: "Reached pro in the cold deploy window (migration batch 0005..0020, 14/14 checks). Gate R10 met: Restrictions automations can be activated in pro.",
      },
    ],
    evidence: [
      {
        kind: "document",
        provider: "nahuali",
        externalRef: "episode_1782977925000_691",
        title: "PBI 267417 restrictions/deferred redesign — analysis, ADO and decisions",
        excerpt:
          "Decisiones producto: (1) deferred=cola contada; (2) cap campaña padre=árbol root_campaign_id incl. tareas manuales; (3) semana=lunes 00:00 UTC global, drenaje lunes 04:00 UTC; (5) anti-acumulación TTL 4sem+tope 3 re-difer+alerta>10; (6) trigger=una vez para siempre por contacto; enum post_actions_fired=dejar legacy (no DROP VALUE), solo ADD VALUE 'deferred'.",
        occurredAt: "2026-07-02T07:38:45Z",
      },
      {
        kind: "document",
        provider: "nahuali",
        externalRef: "episode_1782979132000_695",
        title: "Audit of the 267417 analysis: two premises refuted, gaps confirmed",
        occurredAt: "2026-07-02T07:58:52Z",
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0009_deferred_enum_counting_index_istrigger.sql",
        excerpt:
          "execution_decision += 'deferred' (lo usa SE3; post_actions_fired queda legacy, nunca DROP VALUE — pro conserva ~869 filas de auditoría).",
      },
      {
        kind: "document",
        title: "apps/scheduler/src/automations/deferred-drain.ts:45-51, :215, :280, :314",
        excerpt:
          "const MAX_REDEFERS = 3; const TTL_WEEKS = 4; /** Drain instant within the target week: Monday 04:00 UTC */ const DRAIN_HOUR_MS = 4 * 3600 * 1000; … if (Number(depth?.n ?? 0) > 10)",
      },
      {
        kind: "document",
        title:
          "packages/automations-engine/src/engine.ts:290-295 — root-tree cap counts manual tasks",
        excerpt:
          "4bis. Parent-campaign terminal cap (Epic 267417 SE2, AC6): counts TASKS of the contact across the whole root tree — manual tasks included (decisión 2) — against the ROOT campaign's max_tasks_per_contact.",
      },
      {
        kind: "document",
        title: "packages/automations-engine/src/limit-trigger.ts:11-18 — once forever",
        excerpt:
          "Edge-triggered, once FOREVER per (scope, source, contact): the persisted mark in automation_limit_firings is the test-and-set — only the caller whose insert wins fans out ONE candidate per active subscribed `Restrictions` automation.",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#407",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/407",
        title: "feat/restrictions-executions-count",
        occurredAt: "2026-07-03T09:59:19Z",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#409",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/409",
        title: "feat/restrictions-deferred",
        occurredAt: "2026-07-03T15:05:57Z",
      },
    ],
    participants: [
      {
        role: "decider",
      },
      {
        displayName: "Fravi",
        role: "consulted",
      },
    ],
  },
  {
    key: "cold-deploy-manual-control",
    title:
      "Run the Epic 267417 cold deploy under manual control: no kill switch, no maintenance flag, no PITR",
    type: "process",
    statement:
      "The deploy window is created by hand — the operator stops the Cloudflare Workers cron (deploying the scheduler with crons emptied) and guarantees nobody uses the app; no stop mechanism is built into wrangler.toml or deploy.yml, and the safety net is local dumps rather than paid PITR.",
    context:
      'The audit of the restrictions redesign confirmed the gap: no mechanism existed to stop the app for the cold deploy the plan required — no kill switch or flag in the scheduler, in wrangler.toml or in deploy.yml, and no runbook. Building one cost more than manual control for a single one-off event, so the operator chose manual control and accepted the residue explicitly: inbound CRM lead webhooks and voice-provider callbacks are the only actors that "nobody will use the app" does not cover, and their handling during the window is decided in the moment. At execution time PITR was discarded as well because it is a paid feature; a surgical automations+firings dump (67 KB) plus a full public dump (186 MB) were taken instead. The decision is recorded only in nahuali and in an internal runbook that is deliberately never committed.',
    tags: ["deploy", "process", "scheduler", "incident-risk", "epic-267417"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-02T08:06:39Z",
        body: "Operator decision closing the operational gap the audit had just surfaced: manual control, nothing automated in wrangler.toml or deploy.yml.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-16T11:38:21Z",
        body: "Window executed 11:54-12:16 UTC with full delegation: cutoff bump (PR #437, merged 11:38 UTC), promote to staging (#438), local dumps instead of PITR, cron off, conversion script (11 migrated / 15 skipped / 0 already), merge to main (#439, 12:01 UTC), migration batch 0005..0020, 14/14 checks, ANALYZE, cron back on at 12:05, ten minutes of clean watch.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-16T11:58:00Z",
        body: "Failure mode of manual control found in flight: the pipeline's deploy-scheduler job re-applies the repo's wrangler.toml, which re-enabled the cron mid-window. It was switched off again immediately and no tick slipped through — but the cron lives in the deployed toml, so any pipeline run inside the window undoes the manual stop.",
      },
    ],
    evidence: [
      {
        kind: "document",
        provider: "nahuali",
        externalRef: "episode_1782979599000_696",
        title: "PBI 267417: cold deploy with MANUAL control (operator decision 2026-07-02)",
        excerpt:
          "El cold deploy tiene control manual, no se construye kill-switch ni flag de mantenimiento. El propio usuario para el cron de Cloudflare Workers y garantiza que nadie usa la app durante la ventana. No se automatiza nada en wrangler.toml/deploy.yml para esto. Los webhooks entrantes externos son el único actor no controlado.",
        occurredAt: "2026-07-02T08:06:39Z",
      },
      {
        kind: "document",
        provider: "nahuali",
        externalRef: "episode_1784204057527_1",
        title: "Cold deploy to pro executed (2026-07-16 11:54-12:16 UTC)",
        excerpt:
          "SIN PITR (de pago, descartado por operador): dumps locales como red … cron pro parado vía wrangler crons=[] + triggers deploy (GOTCHA: deploy-scheduler del pipeline re-aplica el toml del repo y reactiva el cron → re-apagado al vuelo tras el job, 0 ticks colados).",
        occurredAt: "2026-07-16T12:14:17Z",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#437",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/437",
        title: "chore/bump-execution-count-cutoff-2026-07-16",
        occurredAt: "2026-07-16T11:38:21Z",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#439",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/439",
        title: "staging → main (cold deploy batch)",
        occurredAt: "2026-07-16T12:01:18Z",
      },
      {
        kind: "document",
        title:
          "apps/scheduler/wrangler.toml:60,107,138 — crons declared per environment, no kill switch",
        excerpt: 'crons = ["* * * * *"] (dev, pre) · crons = ["*/5 * * * *"] (pro)',
      },
    ],
    participants: [
      {
        role: "decider",
      },
    ],
  },
  {
    key: "campaign-ended-rpcs-versioned-lineage",
    title:
      "Version the CAMPAIGN_ENDED RPCs in the migration chain and resolve lineage with a task→campaign fallback",
    type: "architecture",
    statement:
      "Migration 0008 versions rpc_enqueue_campaign_ended_candidates and the campaign-completion RPCs (base: revision 0056 of the pre-squash chain) with the lineage concatenation done in SQL, and adds automation_executions.lineage as one entry per hop; downstream events take the task's caused_by_execution_id and inherit the campaign's when it is null, a missing ancestor degrades to an empty lineage instead of blocking emission, and TASK_MARKED_REVIEWED is deliberately left out of the causal chain.",
    context:
      "The cascade guard MAX_LINEAGE_DEPTH=3 was inert in production and its counting was broken: extendLineage pushed two ids per hop while isLineageTooDeep compared raw array length, cutting chains on the second real hop instead of the third. Two findings shaped the fix. First, emitCampaignEnded was dead code — CAMPAIGN_ENDED is enqueued from inside the completion RPCs, so the lineage concat has to live in SQL, not in TypeScript. Second, those RPC bodies had never been versioned in the active migration chain (they were last touched at revision 0056 before the 2026-05-26 squash), so a fresh database came up without them. The task→campaign fallback closes the depth bypass where leads ingested from the CRM into a caused subcampaign would reset depth to zero. TASK_MARKED_REVIEWED is excluded on purpose: human review breaks the causal chain — a product decision, not an oversight. Historical candidates (~400k in pro at the time) degrade to depth 0 with no data migration: cheap accepted debt, since the field had never been populated in production anyway.",
    tags: ["automations", "lineage", "db", "scheduler", "epic-267417"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-02T10:00:22Z",
        body: "Lineage becomes one entry per hop, persisted per execution, with migration 0008 owning the SQL-side concat for CAMPAIGN_ENDED (commit dcc700c).",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-02T10:07:38Z",
        body: "Causal precedence pinned down at the TS emit points: the task's own ancestry wins and a task without one inherits its campaign's (mixed cascade), with fail-open degradation to []. Dead emitCampaignEnded removed in the same commit (0a31710).",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-03T09:02:36Z",
        body: "Merged as PR #406, with CI changed to run the automations-engine and scheduler tests and to apply migrations before the scheduler deploy (expand-first).",
      },
      {
        type: "reaffirmed",
        occurredAt: "2026-07-08T00:00:00Z",
        body: "Architecture refresh confirmed the guard is fixed and context.lineage is populated on every path — TASK_FINISHED and CAMPAIGN_DAY_ENDED in TS, DAILY_AT_HOUR in the daily synthesizer, CAMPAIGN_ENDED in SQL inside the RPC (the dominant path) and the «Límite alcanzado» fan-out — with a four-generation cascade integration test.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "dcc700c",
        title:
          "feat(core): lineage semantics + per-execution persistence + CAMPAIGN_ENDED RPC lineage (PBI 273903)",
        excerpt:
          "The cascade guard (MAX_LINEAGE_DEPTH=3) was inert in production and its counting was broken … Never populated in prod, so the shape change is back-compat free; historical candidates degrade to depth 0.",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "0a31710",
        title:
          "feat(core): resolve lineage at TS emit points with task→campaign fallback (PBI 273903)",
        excerpt:
          "pickCausalExecutionId (task ancestry wins, campaign fallback closes the mixed-cascade bypass) … Remove dead emitCampaignEnded: CAMPAIGN_ENDED is enqueued by the completion RPCs (migration 0008 owns its lineage concat in SQL).",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#406",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/406",
        title: "feat/automations-lineage-hardening",
        occurredAt: "2026-07-03T09:02:36Z",
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0008_execution_lineage_and_campaign_ended_rpcs.sql:1-19",
        excerpt:
          "CAMPAIGN_ENDED is enqueued from inside the campaign-completion RPCs (not from the TS emit helpers — emitCampaignEnded was dead code), so the lineage concat must live in SQL. Base: revision 0056 of the pre-squash chain … These bodies were not versioned in the active chain until now. Degradation (spec R8): a missing ancestor execution row degrades to an empty lineage — completion/enqueue is never blocked.",
      },
      {
        kind: "document",
        title: "apps/scheduler/src/automations/lineage-resolver.ts:45-55",
        excerpt:
          "Causal precedence for task-scoped events (spec R4): the task's own ancestry wins; a task without one inherits its campaign's (mixed cascade — leads ingested into a caused subcampaign cannot reset depth).",
      },
      {
        kind: "document",
        provider: "nahuali",
        externalRef: "episode_1776752909000_341",
        title: "Automations engine — Epic 267417 complete in dev (2026-07-08)",
        excerpt:
          "TASK_MARKED_REVIEWED excluido a propósito (revisión humana rompe cadena causal, decisión de producto). Test e2e de cascada real de 4 generaciones: lineage-cascade.integration.test.ts.",
      },
    ],
  },
  {
    key: "restrictions-bypass-tree-cap",
    title:
      "Restrictions automations bypass the root-tree cap and cannot create subcampaigns in campaign scope",
    type: "architecture",
    statement:
      '`bypassTreeCap = snapshot.scheduler === "Restrictions"` skips step 4bis — the root-tree max_tasks_per_contact cap — for Restrictions automations while their own per-automation caps still apply; a campaign-scope subscription may not carry NEW_SUBCAMPAIGN, rejected on create, on update and when advancing the wizard; and the scheduler\'s compatibility set is {NEW_SUBCAMPAIGN, NEW_CAMPAIGN}, with EXTERNAL_ACTION excluded.',
    context:
      "Restrictions automations ARE the configured reaction to a crossed cap, so evaluating them under the very tree cap that fired them would silence campaign-scope subscriptions entirely — hence the bypass. A judgment-day reviewer then showed the bypass had a hole: a NEW_SUBCAMPAIGN with campaign scope re-injects tasks into the tree that just hit its ceiling, so the cap would stop being a real ceiling; NEW_CAMPAIGN escapes to a fresh tree and is the intended reaction, so subcampaigns were forbidden in that scope instead of removing the bypass. EXTERNAL_ACTION is excluded for the same reason as the campaign-level events: a campaign-cap hit can originate from manual tasks, so no taskId is guaranteed and the external-action payload requires one. Two debts registered knowingly at the time: the bypass keys on the scheduler alone rather than on subscribedScope, and automation_limit_firings carries no CHECK constraint tying scope to sourceId.",
    tags: ["automations", "restrictions", "campaigns", "epic-267417"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-03T15:39:38Z",
        body: '«Límite alcanzado» trigger and the Restrictions scheduler land together with the bypass: "Restrictions automations bypass the tree cap: they ARE the reaction to it — without the bypass campaign-scope subscribers could never run" (commit 4b27b1d, migration 0012).',
      },
      {
        type: "challenged",
        occurredAt: "2026-07-03T15:55:33Z",
        body: "Judgment-day round 1: with the 4bis bypass, a campaign-scope NEW_SUBCAMPAIGN would re-inject tasks into the very tree whose cap fired. Closed with a three-surface guard (server-side on create and update, plus the wizard's canAdvance) and an AC6 integration test, rather than by dropping the bypass (commit fe00850).",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-03T16:01:50Z",
        body: "Merged as PR #410.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-06T07:08:13Z",
        body: "Verified live in dev against the deployed scheduler: crossing MAX_TOTAL produced decision=restricted plus one firing mark and a fan-out, and the subscribed Restrictions automation executed on the next tick and created a real active campaign — the bypass doing exactly what it was designed for.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "4b27b1d",
        title: "feat(core): «Límite alcanzado» trigger + Restrictions scheduler (SE4, PBI 273908)",
        excerpt:
          "Restrictions automations bypass the tree cap: they ARE the reaction to it — without the bypass campaign-scope subscribers could never run.",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "fe00850",
        title: "fix(core): SE4 hardening per judgment-day round 1",
        excerpt:
          "campaign-scope subscriptions can no longer create subcampaigns: with the 4bis bypass a NEW_SUBCAMPAIGN would re-inject tasks into the very tree whose cap fired — enforced server-side (validateRestrictionsSubscriptionActions on create+update) and in the wizard (canAdvance), verified by the AC6 integration test.",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#410",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/410",
        title: "feat/restrictions-limit-trigger",
        occurredAt: "2026-07-03T16:01:50Z",
      },
      {
        kind: "document",
        title: "packages/automations-engine/src/engine.ts:296-301",
        excerpt:
          'SE4: `Restrictions` automations ARE the configured reaction to a crossed cap — evaluating them under the very tree cap that fired them would silence the feature for campaign scope entirely. They bypass 4bis; their own per-automation caps (step 5) still apply. const bypassTreeCap = snapshot.scheduler === "Restrictions";',
      },
      {
        kind: "document",
        title: "apps/app/src/lib/automations-compatibility.ts:45-49 and 105-130",
        excerpt:
          'Restrictions: new Set(["NEW_SUBCAMPAIGN", "NEW_CAMPAIGN"]) … Campaign-scope «Límite alcanzado» subscriptions may NOT create subcampaigns: the subscriber bypasses the tree cap (it IS the configured reaction to it), so a NEW_SUBCAMPAIGN inside the SAME capped root would re-inject tasks past the cap it reacted to — the cap would stop being a real ceiling (judgment SE4 E CRITICAL).',
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0012_limit_trigger_restrictions.sql",
        excerpt:
          'ALTER TYPE "public"."scheduler_type" ADD VALUE IF NOT EXISTS \'Restrictions\'; … CREATE UNIQUE INDEX "automation_limit_firings_scope_source_contact_idx" ON "automation_limit_firings" USING btree ("scope","source_id","contact_id");',
      },
    ],
  },
  {
    key: "postactions-conversion-manual-script",
    title:
      "Run the postActions→Restrictions conversion as a manual script outside the migration chain",
    type: "workaround",
    statement:
      "The postActions→Restrictions conversion lives in packages/db/scripts/migrate-postactions-to-restrictions.ts and is run by hand between the deploy that applies migration 0013 and the deploy that applies 0014, never as a migration.",
    context:
      "drizzle-kit migrate runs every pending migration inside ONE transaction and Postgres refuses to use an enum value added in that same transaction (\"unsafe use of new value\"). Migration 0012 adds the 'Restrictions' scheduler value, so a lagging environment — pre and pro were still on migration 0004 — applying 0012+0013 together would abort the whole batch. The alternative, splitting the deploy into two passes so the ADD VALUE commits first, was judged more expensive than one documented manual step. To keep that safe, migration 0013 stays data-only and writes the text `scope` column instead of the enum literal, and the script is idempotent: the automation it creates gets the deterministic id `{original}-limitrx` and is inserted with ON CONFLICT (id) DO NOTHING. Automations that only had the legacy weekly trigger are deliberately not converted 1:1 (MAX_PER_WEEK can never be a trigger, AC13); the loss was reported to the PO. Three days later PR #414 added an idempotent pre-flight to the script (ALTER TYPE … ADD VALUE IF NOT EXISTS plus two ADD COLUMN IF NOT EXISTS) because pre/pro on 0004 lacked both the enum value and the subscribed_* columns the script writes.",
    tags: ["automations", "db", "migrations", "deploy"],
    reviewBy: "2026-07-16",
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-03T00:00:00Z",
        body: "Chosen while retiring the legacy post-actions machinery (SE5, PBI 273909). Day known from the commit; the deliberation itself has no earlier written trace.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-03T16:56:35Z",
        body: "Merged in PR #411 (merge 73cc0aa) together with migration 0013 (data-only) and 0014 (drops automation_post_action_firings and automations.post_actions).",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-06T06:29:19Z",
        body: "PR #414 added the idempotent pre-flight to the script after the audit found pre/pro (migration 0004) had neither the 'Restrictions' enum value nor the subscribed_scope/subscribed_target_id columns; migration 0012 also gained IF NOT EXISTS on those three statements.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-16T12:00:00Z",
        body: "Run by hand inside the pro cold-deploy window (11:54–12:16 UTC): 11 automations migrated, 15 skipped, 0 already migrated, matching the pre-window audit. Pro was the last environment to cross 0014, so the exit condition is met everywhere and the script is now dead weight still sitting in the repo.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "f519cd7",
        title:
          "feat(core): retire legacy post-actions machinery (SE5, PBI 273909) — creates the script and migrations 0013/0014",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#411",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/411",
        title: "feat(core): retire legacy post-actions machinery (SE5, PBI 273909)",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#414",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/414",
        title: "fix(db): pre/pro conversion prerequisites + pro cold-deploy runbook",
      },
      {
        kind: "document",
        title: "packages/db/scripts/migrate-postactions-to-restrictions.ts:1-28 (header)",
        excerpt:
          "Vive como SCRIPT (no como migración) porque usa el valor de enum 'Restrictions' añadido en la 0012: el migrador de drizzle ejecuta todas las migraciones pendientes en UNA transacción, y un entorno atrasado que aplique 0012+0013 juntas no puede usar el valor nuevo en esa misma transacción (Postgres: \"unsafe use of new value\").",
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0013_postactions_data_migration.sql:3-11 (header)",
        excerpt:
          "IMPORTANTE: esta migración NO usa el literal 'Restrictions' del enum: el migrador de drizzle ejecuta TODAS las migraciones pendientes en UNA transacción, y un entorno atrasado (pre/pro) correría 0012 (ADD VALUE) y 0013 juntas.",
      },
    ],
    participants: [
      {
        displayName: "Francisco",
        organization: "Atlax",
        role: "informed",
      },
    ],
  },
  {
    key: "deferred-history-jsonb",
    title: "Track deferred-queue history in an append-only jsonb column on the row",
    type: "architecture",
    statement:
      "Every automation_deferred_executions row carries its own append-only `history` jsonb column (events deferred, redeferred, reclaimed, executed, closed) written by the scheduler drain and rendered as an expandable timeline in the dashboard.",
    context:
      "The queue row mutates in place — status, defer_week, deferral_count, claim fields are overwritten on every drain pass — so a deferral left no trace of what had happened to it. Option A (a jsonb column on the row itself) was chosen over the alternative of a separate events table. The event shape lives in packages/types as DeferredHistoryEvent so the two writers (drizzle adapter and drain) and the dashboard reader cannot silently diverge; `recovered` is a boolean flag attached to the `executed` event, not an event of its own. Migration 0016 backfills pre-existing rows with a deliberately monolithic, idempotent UPDATE (only rows whose history is still '[]'), synthesising an initial event from first_deferred_at and a terminal one from updated_at, both marked `backfilled: true` — accepted as approximate because dev had 1 row and pre/pro none when it shipped. Residual warning from judgment round 1 (non-blocking, left as possible fast-follow): the `reclaimed` event has no counter, its only bound is the 4-week TTL, so a worker dying repeatedly on the same row could pile up thousands of reclaims before ttl_expired closes it.",
    tags: ["automations", "deferred-queue", "db", "observability"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-06T00:00:00Z",
        body: "Option A (append-only jsonb column on the row) chosen over a separate event table. Day known; hour approximate.",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-06T08:32:41Z",
        body: "Judgment round 1 hardening (b822cc3): reaping an expired lease now also appends a `reclaimed` event, so a worker that dies mid-drain is not invisible in the timeline.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-06T08:37:24Z",
        body: "Merged in PR #417 (merge 41bc763) with migration 0016 and the expandable timeline in the automation detail page.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "c67fad6",
        title: "feat(app): transition history on deferred-queue rows (PBI 274244)",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "b822cc3",
        title: "fix(app): deferred history hardening per judgment round 1",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#417",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/417",
        title: "feat(app): transition history on deferred-queue rows (PBI 274244)",
      },
      {
        kind: "document",
        title: "packages/db/drizzle/0016_deferred_history.sql:2-10 (backfill comment)",
        excerpt:
          "Backfill aproximado para filas anteriores a la mejora (PBI 274244): UPDATE monolítico deliberado: la cola nació en SE3 (2026-07-03) — a fecha de esta migración dev tiene 1 fila y pre/pro 0. Idempotente: solo toca filas con history vacío.",
      },
      {
        kind: "document",
        title: "packages/types/src/automations.ts:31-46 (DeferredHistoryEvent)",
        excerpt:
          "One lifecycle event of a deferred-queue row (PBI 274244). Shared by the writers (scheduler adapter + drain) and the reader (dashboard) so the shape cannot silently diverge.",
      },
    ],
  },
  {
    key: "tasks-count-estimated",
    title: "Count the task listing with estimated counts and ship no executed_at index",
    type: "workaround",
    statement:
      'getTasksPaginated counts with PostgREST `count: "estimated"` (exact below the max-rows threshold, planner estimate beyond it) and the tasks table deliberately carries no executed_at index.',
    context:
      "The exact count re-counted the whole filtered set on EVERY page request; together with the data query it added up to ~60% of pro's total DB load (PBI 273184, from the pro Query Performance audit) and pushed the counts past the authenticated role's 8s statement_timeout (7.7–7.9s observed in pg_stat_statements), so the Task Queue kept failing in production with \"canceling statement due to statement timeout\". The trade-off is written into the code: totals and page counts for very large sets are approximate. An executed_at index was in the first cut of migration 0017 and was pulled in judgment round 1: the judge proved the default task-queue view filters scheduled_for (already indexed), not executed_at, so the index would only tax the completion UPDATE, the hottest write path; the exit condition is recorded in the schema — revisit only with a pro EXPLAIN showing executed_at as the hot predicate. Shipped to develop in PR #418 and backported to main the same evening as hotfix PR #420, complemented by a pro-only index (tasks_lead_status_hotfix_idx) created manually outside drizzle so the migration journal would not diverge from develop.",
    tags: ["tasks", "performance", "db", "incident"],
    reviewBy: "2026-07-16",
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-06T00:00:00Z",
        body: "Accepted in PBI 273184 as the trade-off for the pro Query Performance audit. Day known; hour approximate.",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-06T11:45:14Z",
        body: "Judgment round 1 (e4446bb): tasks_executed_at_idx dropped because its justification was false, and 0017's statements reordered to the scheduler's runtime lock order (tasks → deferred → executions → firings) so a live dev tick cannot AB-BA-deadlock with the migration transaction.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-06T11:50:09Z",
        body: "PR #418 merged into develop (merge a634be8) with migration 0017.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-06T18:58:37Z",
        body: "Backported to main as hotfix PR #420 (merge ac74d54) to stop the recurring pro timeouts before the cold deploy.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-08T11:36:00Z",
        body: "Reported from the business side: the listing showed 7,495 tasks while the export returned 3,032 for the same filter — the planner estimate was off by 2.5× because pro had neither the 0017 indexes nor a fresh ANALYZE. The export was correct. Follow-up left for after the cold deploy: revisit count=exact (milliseconds with tasks_lead_status_idx) or at least trust the runbook's ANALYZE.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "43b482d",
        title: "perf(db): index FK-backing + task listing, count=estimated (PBI 273184)",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "e4446bb",
        title: "fix(db): drop executed_at index, lock-order 0017 per judgment round 1",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "53ed99f",
        title: "perf(tasks): count exact -> estimated in task listing (hotfix pro)",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#418",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/418",
        title: "perf(db): slow queries PBI 273184",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#420",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/420",
        title: "perf(tasks): count exact -> estimated in task listing (hotfix pro)",
      },
      {
        kind: "document",
        title: "apps/app/src/actions/tasks.ts:663-671 (trade-off comment)",
        excerpt:
          '"estimated": exact while the filtered set is below PostgREST\'s max-rows threshold, planner estimate beyond it. The exact count was recounting the whole filtered set on EVERY page request — with the data query itself it added up to ~60% of total pro DB load (PBI 273184). Trade-off accepted in the PBI: totals/pages for very large sets are approximate.',
      },
      {
        kind: "document",
        title: "packages/db/src/schema/tasks.ts:99-103 (executed_at index note)",
        excerpt:
          "NOTE (PBI 273184 judgment): an executed_at index was considered and deliberately NOT added — the default view filters scheduled_for (already indexed above); executed_at is only an explicit filter, and the index would tax the completion UPDATE (the hottest write path). Revisit only with a pro EXPLAIN showing executed_at as the hot predicate.",
      },
    ],
  },
  {
    key: "internal-docs-never-committed",
    title: "Internal docs under docs/ are never committed",
    type: "process",
    statement:
      "Operator-internal docs under docs/ (PBI notes, runbooks, drafts) stay on the local machine; .gitignore excludes docs/drafts/, docs/PBI-*.md and docs/RUNBOOK-*.md so they cannot reach the repo.",
    context:
      'The 229-line cold-deploy runbook for Epic 267417 reached develop with PR #414 because its filename matched none of the existing ignore patterns — the "internal docs are personal" rule existed only as habit, mechanised just for docs/drafts/ and docs/PBI-*.md. It was removed 9 minutes after landing and the missing pattern added in the same commit, turning the habit into a mechanism. The operating rule that follows: check the ignore patterns (git check-ignore) before creating anything under docs/. Nothing was decided about whether such docs should exist — only about where they live.',
    tags: ["docs", "process", "git"],
    events: [
      {
        type: "consequence_observed",
        occurredAt: "2026-07-06T06:29:19Z",
        body: "The cold-deploy runbook landed on develop with PR #414 (merge 1ef6de1): the unwritten rule had no mechanism covering that filename.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-06T06:33:23Z",
        body: "Commit 5be4914 removes the runbook from the repo and adds docs/RUNBOOK-*.md to .gitignore.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-06T06:38:52Z",
        body: "PR #415 merged (merge 10d3fd2): 229 lines deleted, one ignore pattern added — 9 minutes after the file reached develop.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "5be4914",
        title: "chore(docs): remove internal runbook from the repo",
        excerpt:
          "Internal operator docs live locally under docs/ and never get committed (same policy as docs/PBI-*.md). The cold-deploy runbook slipped through because its name missed the ignore pattern — removed and docs/RUNBOOK-*.md added to .gitignore so it cannot recur.",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#415",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/415",
        title: "chore(docs): remove internal runbook from the repo",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#414",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/414",
        title:
          "fix(db): pre/pro conversion prerequisites + pro cold-deploy runbook (how the runbook got in)",
      },
      {
        kind: "document",
        title: ".gitignore:46-49",
        excerpt:
          "docs/drafts/\n# PBI planning / addendum docs — per-PBI working notes, not repo-owned\ndocs/PBI-*.md\ndocs/RUNBOOK-*.md",
      },
    ],
  },
  {
    key: "subcampaign-date-clamp",
    title: "Clamp offset-computed campaign dates to the trigger date for once-per-event schedulers",
    type: "architecture",
    statement:
      "Offset-computed subcampaign and campaign dates anchor on max(predecessor.startDate, eventDate) — the whole window slides forward preserving its length — but only for the schedulers listed in DATE_CLAMP_SCHEDULERS = {TASK_FINISHED, CAMPAIGN_ENDED, Restrictions}.",
    context:
      'Incident of 2026-07-06 in pro (KIN Cosmetics contact): a campaign started Friday 07-03, its call ran Monday 07-06 after the weekend, the automation computed start 07-04 from the raw offset, and the contact was redialled 50 minutes after a "No answer" — the operator had configured "retry in N days" and got a same-day recall; such past dates otherwise died as DATE_IN_PAST. Dynamic (outcome_new_call_date) and absolute-date modes were left untouched, and on-time chains stay byte-identical. The membership set is not cosmetic: dual blind review showed a global clamp broke the documented dedup invariant (predecessor, start, end), because clamped dates make the key a function of the evaluation day — DAILY_AT_HOUR and CAMPAIGN_DAY_ENDED re-fire the same rule per lookback/campaign day BY DESIGN and rely on date-stable dedup to make re-fires no-ops, so they stay unclamped. Round 2 then moved CAMPAIGN_ENDED IN (enqueued exactly once, atomically, by the rpc_complete_campaign_* RPCs, and the only scheduler the UI allows for campaign chaining — the exact class the incident hit) and TASK_MARKED_REVIEWED OUT (its RPC enqueues on every false→true transition). The premise accepted and test-pinned at the time was that one wave per day for clamped schedulers is a deliberate cohort; that premise fell on 2026-07-24, when daily fragmentation appeared in pro and wave identity stopped including dates. The clamp survived that redesign because it still decides where a new wave\'s window lands, and the "a wave whose window already started is not joined" guard was re-implemented explicitly as reusableOnOrAfter.',
    tags: ["automations", "campaigns", "scheduler", "incident"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-07T06:38:42Z",
        body: "First implementation (a6b516b) the morning after the pro incident; there is no earlier written trace, so the commit is the anchor.",
      },
      {
        type: "challenged",
        occurredAt: "2026-07-07T07:02:16Z",
        body: "Dual blind review, round 1: both judges showed that a global clamp makes the dedup key a function of the evaluation day — for DAILY_AT_HOUR each day would mint a near-duplicate campaign and a fresh call to the same contact, reintroducing the incident's failure mode by another path. The clamp was gated behind DATE_CLAMP_SCHEDULERS (642f6df).",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-07T07:11:48Z",
        body: "Round 2 corrected the membership (004b081): CAMPAIGN_ENDED moved IN, TASK_MARKED_REVIEWED moved OUT, Restrictions stayed IN with its per-crossing-day cohort semantics documented and test-pinned. The rationale now lives on the constant, one line per scheduler.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-07T07:30:50Z",
        body: "Merged in PR #424 (merge e115532) with a dedicated 402-line date-clamp test suite.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-24T00:00:00Z",
        body: "Daily wave fragmentation in pro (CHL_No answer #1 and #2) proved the per-day cohort premise wrong: with dates inside the dedup key, a clamped trigger on a new day minted a new campaign instead of filling the live one.",
      },
      {
        type: "reaffirmed",
        occurredAt: "2026-07-24T09:02:13Z",
        body: "The wave-identity fix (51c9f48) took dates out of the dedup key but kept DATE_CLAMP_SCHEDULERS unchanged — the clamp still decides where a new wave's window lands — and re-implemented the started-window guard explicitly as reusableOnOrAfter.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "a6b516b",
        title: "fix(core): clamp offset-computed campaign dates to the trigger date",
        excerpt:
          "incident 2026-07-06 in pro: campaign started Friday 07-03, its call executed Monday 07-06 after the weekend, the automation computed 07-04 and the contact was redialed 50 minutes after a No answer",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "642f6df",
        title: "fix(core): gate the date clamp to once-per-event schedulers per judgment round 1",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "004b081",
        title: "fix(core): correct DATE_CLAMP_SCHEDULERS membership per judgment round 2",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#424",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/424",
        title: "fix(core): clamp offset campaign dates to trigger date (same-day recall)",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "51c9f48",
        title:
          "fix(core): wave identity — static-window campaign dedup without dates (keeps the clamp, adds reusableOnOrAfter)",
      },
      {
        kind: "document",
        title: "packages/automations-engine/src/engine.ts:18-54 (DATE_CLAMP_SCHEDULERS rationale)",
        excerpt:
          "Schedulers whose offset-computed campaign dates are clamped to the event date (see computeSubcampaignDates), AND whose reuse lookup applies the KIN guard (`reusableOnOrAfter`): a wave whose window already started is not joined — a fresh clamped wave is created instead (incident 2026-07-06: a late trigger must not produce a same-day recall).",
      },
    ],
  },
  {
    key: "callback-hour-slide",
    title: "Preserve the pacted callback hour across deferrals; only the engine slides past dates",
    type: "architecture",
    statement:
      "The automation engine's field resolver parses outcome_new_call_date with slidePastWithinDays = CALLBACK_SLIDE_WINDOW_DAYS (35), sliding an already-past pacted datetime forward to the next future occurrence of the same local wall-clock hour; persistence consumers (apps/app, vala-analysis) keep strict semantics, and validity is judged against the engine's eventDate instead of the process wall clock.",
    context:
      "Real production case (client Paz, 2026-07-06): a WITHDATE automation that hits MAX_PER_WEEK is deferred into the next ISO week and drained on Monday, and by drain time the client's pacted datetime is usually already past — parseCallbackDateToUtc failed DATE_IN_PAST, the condition `outcome_new_call_date_valid is yes` stopped matching, and the client's request was dropped silently. Making the parser lenient for everyone was rejected: the stored outcome must remain literally what the client said, so the slide is opt-in and only the engine's field resolver opts in. The same change made the resolver deterministic (it received the engine's eventDate as `now`), which a pre-merge counter-proof showed was not theoretical: any replay whose eventDate differed from the real clock produced wrong results. The bound started at 14 days (one deferral cycle plus drain lag) and the PR's dual blind review raised it to 35: deferred-drain allows MAX_REDEFERS=3 weekly hops under TTL_WEEKS=4, so a pacted date can be ~28 days old at its final drain, and 14 reinstated the silent drop for exactly the repeatedly-capped profile that motivated the fix. Decided in-session with no ticket; the rationale lives in the commit bodies and in the constant's docstring.",
    tags: ["automations", "restrictions", "scheduler", "timezone", "callbacks"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-07T09:40:05Z",
        body: "Opt-in slidePastWithinDays added to the parser, timezone-aware so the wall-clock hour survives DST; the engine field resolver is the only consumer, and it starts judging validity against the engine's eventDate rather than the process clock. Initial bound: 14 days. (Timestamp is the first commit — the choice itself was never recorded earlier.)",
      },
      {
        type: "challenged",
        occurredAt: "2026-07-07T10:03:37Z",
        body: "Dual blind review, round 1, both judges: the campaignId-fallback branch of resolveFields called the parser without now/slidePastWithinDays, silently reintroducing the dropped-callback bug, and the 14-day bound was shorter than the worst-case drain journey (MAX_REDEFERS=3 x TTL_WEEKS=4 ≈ 28 days). Bound raised to 35 and the fallback branch aligned.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-07T10:15:29Z",
        body: "Merged to develop as PR #428 (merge 0531817), then to main the same morning via PR #429.",
      },
      {
        type: "reaffirmed",
        occurredAt: "2026-07-07T00:00:00Z",
        body: "Verified 1:1 against the real Paz case right after the merge (exact hour not recoverable): outcome 120476, pacted 2026-07-07T07:30Z, campaign #41 — deferred to W29 with drainAfter 2026-07-13T04:00Z, then drained on 13-07 creating a subcampaign whose dynamic window is 07:30-08:30Z, the client's hour. A pre-merge worktree counter-proof (ae987a2) failed both phases with conditions_not_met.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "7995638",
        title: "fix(core): preserve the pacted callback hour across weekly-cap deferrals",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "1019ced",
        title: "fix(core): callback-slide hardening per judgment round 1",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#428",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/428",
        title: "fix(core): preserve the pacted callback hour across weekly-cap deferrals",
      },
      {
        kind: "document",
        title:
          "CALLBACK_SLIDE_WINDOW_DAYS rationale (packages/automations-engine/src/conditions/field-resolvers.ts:47-55)",
        excerpt:
          "Must cover the WORST-CASE re-defer journey of a weekly-cap deferral, not just one cycle: deferred-drain allows MAX_REDEFERS=3 extra weekly hops with TTL_WEEKS=4 before closing the row, so a pacted date can be up to ~28 days old at its final drain. 35 = that ceiling + one week of margin.",
      },
      {
        kind: "document",
        title:
          "Paz full-cycle simulation (paz-full-cycle.sim.test.ts, scratchpad copy) plus pre-merge counter-proof in worktree ae987a2",
        occurredAt: "2026-07-07T00:00:00Z",
      },
    ],
  },
  {
    key: "global-budget-all-inflight",
    title: "Count every in-flight call against the global budget, with a 30-minute zombie TTL",
    type: "architecture",
    statement:
      "The `ip` CTE of claimEligibleTasks counts in-flight and freshly-claimed tasks from campaigns in ANY status — only the campaign_slots join stays scoped to active campaigns — and IN_PROGRESS_SLOT_TTL_MINUTES = 30 drops stale in_progress rows from the budget.",
    context:
      "Reported in production on 2026-07-07 as \"88 in progress against a global limit of 50\". The investigation cleared the limit: a sweep-line reconstruction over the 4,052 tasks executed that day put the real peak at 49 simultaneous calls (14:39 UTC); the dashboard's 88 counted status=in_progress rows, which include calls already hung up waiting for polling (4-6 min mean lag, p90 ~8.5 min, mean call 19s, MAX_POLL_BATCH_SIZE=50 per pass). What it did surface was a latent hole: auto-created subcampaigns routinely complete with calls still in flight, and the ip CTE only subtracted in-flight calls of status='active' campaigns, so those slots became invisible to the global budget — while the query's own comment already promised \"we subtract ALL in-flight calls\". Leaving stuck slots consuming budget forever was rejected; the TTL is the chosen bound, with the residual risk written on the constant: a genuinely live call running past 30 minutes disappears from ip and its slot can be re-launched into, so the guarantee holds for the DB-tracked count, not the physical provider count (observed max call in pro ~10 min, so 30 leaves 3x headroom). The PBI 262530 Phase 3e 'activating' guard was deliberately left alone — it lives in the competing CTE, on the claim side, not in slot accounting.",
    tags: ["scheduler", "concurrency", "incident", "campaigns", "database"],
    events: [
      {
        type: "consequence_observed",
        occurredAt: "2026-07-07T00:00:00Z",
        body: "Production report: the dashboard shows 88 tasks in progress against a configured global limit of 50 (exact hour of the report not recorded).",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-08T05:58:31Z",
        body: "Investigation verdict: the limit held — real peak 49 of 50 at 14:39 UTC, reconstructed sweep-line from outcomes.call_duration_secs. The 88 was polling lag, not over-dialling. The latent risk found instead: the ip CTE only discounted in-flight calls of active campaigns.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-08T14:48:38Z",
        body: "ip CTE made campaign-status-agnostic and bounded by IN_PROGRESS_SLOT_TTL_MINUTES = 30; NULL executed_at rows still count because recovery fails them within 10 minutes.",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-08T15:08:23Z",
        body: "Dual blind review APPROVED unanimously (0 critical, 0 warning, 4 INFO). Two INFO applied in 98c9bb0: the TTL constant is exported and shared with the integration suite's isolation predicate instead of duplicating the window as a SQL literal, and the CTE comment now states that the fresh-claim branch is status-agnostic too.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-08T15:12:50Z",
        body: "Merged to develop as PR #430 (merge 1ade0a3), and to main the same day.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "4541f76",
        title: "fix(core): count all in-flight calls in the global concurrency budget",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "98c9bb0",
        title: "fix(core): share the slot-TTL constant with the test isolation predicate",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#430",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/430",
        title: "fix(core): count all in-flight calls in the global concurrency budget",
      },
      {
        kind: "document",
        title:
          "Global concurrency investigation, pro 2026-07-07 (sweep-line reconstruction: real peak 49/50; polling lag 4-6 min mean, p90 ~8.5 min)",
        occurredAt: "2026-07-08T05:58:31Z",
      },
      {
        kind: "document",
        title:
          "IN_PROGRESS_SLOT_TTL_MINUTES accepted residual risk (apps/scheduler/src/queries.ts:65-80)",
        excerpt:
          "Residual risk (accepted): a genuinely live call that runs past this bound becomes invisible to `ip` and its slot can be re-launched into, so the globalMax guarantee holds for the DB-tracked count, not the physical provider count.",
      },
    ],
  },
  {
    key: "security-audit-split",
    title: "Ship 10 security audit fixes now; defer 6 until after the cold deploy",
    type: "process",
    statement:
      "Ten findings of the 2026-07-09 audit ship in PR #431 — leaked-credential seed deleted, timing-safe internal auth with the dev bypass removed, API-key expiry enforced, validateCsrfOrigin on every state-changing server action, ILIKE sanitisation, PII redaction in provider errors, fail-closed call windows, dashboard security headers, `bun audit` in CI, and RLS baseline migration 0019 — while six (H-03, M-05, M-07, L-07, M-08, L-06) stay open until after the Epic 267417 cold deploy.",
    context:
      "The audit ran on 2026-07-09 as five parallel per-surface reviews. Its critical finding was a live Supabase/Postgres credential hardcoded as the DATABASE_URL default in packages/db/src/scripts/seed-automations-e2e.ts, present on develop/main/staging since 2026-04-22. The six deferred findings all touch either the polling hot path (H-03, polling without a real claim), deploy mechanics (M-07/L-07), API-key scoping (M-08) or a product call (L-06, notifications), and the Epic had a cold deploy to production pending — so the split is a risk-window decision, not a severity one. Migration 0019 was deliberately designed guarded and idempotent (each policy/grant block fires only when the table has zero policies) and validated as a no-op against dev inside a rollback transaction, precisely so it could ride in the cold-deploy batch without changing anything: live verification on dev/pre/pro showed RLS already enabled with policies scoped to authenticated/service_role and none targeting anon, so there is no current exposure — only the fresh-cold-deploy gap, where the drizzle chain would create the tables with no RLS while Supabase defaults grant the anon role table privileges. Two rounds of dual blind review; round 1 extended CSRF to four more mutations and corrected 0019 to full CRUD on notifications and outcomes, which the dashboard mutates as the authenticated role. Three credential rotations were left to the operator and are not verifiable from the repo.",
    tags: ["security", "rls", "csrf", "deploy", "debt", "audit"],
    reviewBy: "2026-07-16",
    events: [
      {
        type: "clarified",
        occurredAt: "2026-07-09T08:17:09Z",
        body: "Audit completed (5 parallel per-surface reviews). Critical: a real Postgres/Supabase credential hardcoded as a DATABASE_URL default in the e2e seed, on develop/main/staging since commit d84e980 (2026-04-22). Highs: RLS outside the live drizzle chain, internal-auth regression (!== plus a dev bypass), polling without a real claim, API keys with no expiresAt check.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-09T09:47:20Z",
        body: "Split fixed: 10 remediated on branch fix/security-audit-2026-07; 6 deferred by cold-deploy risk (H-03 polling claim hot path, M-05, M-07/L-07 deploy mechanics, M-08 api key scoping, L-06 notifications as a product call). Migration 0019 validated as a no-op against dev in a rollback transaction; db:check reported 20 migrations in sync.",
      },
      {
        type: "challenged",
        occurredAt: "2026-07-09T11:08:32Z",
        body: "Dual blind review round 1: four client-facing mutations still lacked validateCsrfOrigin (batchChangeResult, addContactsToCampaignBatch, createCampaignWithContacts, createTasksForActiveCampaign), and a read-only 0019 baseline would have broken notifications and outcomes on a fresh environment — the dashboard mutates both as the authenticated role.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-09T12:09:00Z",
        body: "Merged to develop as PR #431 (merge 60be85b); judgment day APPROVED in round 2, remote CI green (Code Quality & Build, App E2E Smoke, Security Scan, Commit Authorship, Vercel). develop now at 20 migrations, 0000..0019.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-16T00:00:00Z",
        body: "The stated exit condition happened: the Epic 267417 cold deploy ran on 2026-07-16. As of 2026-07-27 nothing revisits the six deferred findings — no commit since 2026-07-14 mentions security, and neither apps/scheduler/src/polling.ts nor apps/api/src/middleware/auth.ts has changed since the cold deploy.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "97206c3",
        title: "fix(core): security audit remediation (auth, RLS, CSRF, input hardening)",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "c4ebbb6",
        title:
          "fix(core): judgment-day round 1 — CSRF coverage + RLS baseline for dashboard writes",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#431",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/431",
        title: "fix(core): security audit remediation (10 findings)",
      },
      {
        kind: "document",
        title:
          "Security audit of CASARA, 2026-07-09 — 5 parallel per-surface reviews (html-artifacts/casara-auditoria-seguridad-2026-07-09.html, local, never committed)",
        occurredAt: "2026-07-09T08:17:09Z",
      },
      {
        kind: "document",
        title: "Safety contract of packages/db/drizzle/0019_consolidate_rls_baseline.sql",
        excerpt:
          "Every policy/grant block only runs when the table has ZERO existing policies. On dev/pre/pro (which already have policies) every block is skipped — a pure no-op. On a genuinely fresh environment it installs the secure baseline. Fresh-env grants go to `authenticated`/`service_role` only — never `anon`.",
        occurredAt: "2026-07-09T10:13:12Z",
      },
    ],
  },
  {
    key: "postpone-ts7",
    title: "Postpone TypeScript 7; stay on the 6.0 bridge release",
    type: "process",
    statement:
      "The root catalog pins typescript ^6.0.3 for every workspace package and the deprecated baseUrl is gone from packages/ui; the move to the Go-native TS 7 waits until `next build` supports it and knip runs on the stable TS 7.1 API.",
    context:
      "TS 7.0 went GA on 2026-07-08 with the native Go compiler (~10x faster). Two blockers were verified at the time: `next build` breaks under TS 7 (vercel/next.js#95490, no fix in canary 16.3.0-canary.81) and knip needs the TS 6 API until the stable programmatic API lands in 7.1. The deciding number was neither blocker on its own: the monorepo typecheck takes 13s wall, so the native compiler's gain was marginal against the risk of a broken build — that ratio is why the jump was not forced. TS 6.0 was taken anyway because everything deprecated in 6.0 becomes a hard error in 7.0, making it the cheap staging step rather than a leap. Discarded: going straight to 7.0 and working around the blockers. Recorded in the commit body and in a session memory note; no ADR, no ticket.",
    tags: ["tooling", "typescript", "dependencies", "build", "debt"],
    events: [
      {
        type: "clarified",
        occurredAt: "2026-07-13T07:36:01Z",
        body: "Migration analysis: TS 7.0 GA 2026-07-08 (native Go compiler, ~10x); blockers are next build (vercel/next.js#95490, no fix in canary 16.3.0-canary.81) and knip needing the TS 6 API until 7.1; tsconfigs already clean except baseUrl in packages/ui; monorepo typecheck measured at 13s wall — marginal gain. Recommendation: take the 6.0 bridge now.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-13T07:51:48Z",
        body: "Operator's call: postpone TS 7 until Next.js supports it and 7.1 ships the stable API knip needs. Bump 5.9.3 → 6.0.3 completed in the working tree, ci:local green in 40s (9 steps, next build and knip included), zero new type errors.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-13T09:21:17Z",
        body: "The 6.0 bump broke ambient types: TS 6 changed the `types` default from auto-including every visible @types package to [], so packages extending library.json lost node/bun globals (process, Bun, bun:test, node:crypto), and TS2882 rejected the @casara/ui/globals.css side-effect import in both Next apps. Fixed in 74e19c1. CI caught what local did not, because stale nested typescript@5.9.3 installs meant local typechecks still ran the old compiler.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-13T09:42:08Z",
        body: "Merged to develop as PR #433 (merge afb96e7), carrying both the bump and the ambient-types fix.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "f5c7f26",
        title: "build(deps): bump TypeScript to 6.0.3",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "74e19c1",
        title: "fix(core): restore ambient node/bun types and CSS declarations under TS 6",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#433",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/433",
        title: "build(deps): bump TypeScript to 6.0.3",
      },
      {
        kind: "document",
        title: "TypeScript 7.0 migration analysis for casara (session note, 2026-07-13)",
        excerpt:
          "Bloqueantes hoy: next build rompe con TS7 (vercel/next.js#95490, sin fix en canary 16.3.0-canary.81) y knip necesita API TS6 (API nativa estable llega en 7.1). typecheck actual del monorepo: 13s wall — ganancia marginal.",
        occurredAt: "2026-07-13T07:36:01Z",
      },
    ],
  },
  {
    key: "crm-utc-boundary",
    title: "Dates sent to the CRM go out in UTC; interpreting them is the CRM's job",
    type: "agreement",
    statement:
      "CASARA emits ExtractedData.VisitDate to the CRM as the raw ISO-8601 UTC value stored in outcomes.visit_date; converting it to the market's local time is the receiving system's responsibility, and the outbound payload stays unchanged.",
    context:
      "Surfaced while diagnosing a Chile visit in production (task tsk-mrjfitwp2771…, contact cnt-mnzxwxv8xogt, automation aut-mpv8ywenus11 \"AI Visit_LatAm\" posting to Power Automate/Dynamics): outcomes.visit_date stores 11:00 Chile time as 11:00Z — the offset is never applied. The mechanism is a naive parse: parseDateString in apps/scheduler/src/services/vala-analysis.ts builds the value with new Date(year, month-1, day, hour, minute), i.e. the runtime's local time, which is UTC on Cloudflare Workers; drizzle-adapter's toIsoOrNull then serialises it verbatim into the payload. The asymmetry with the sibling field is real and stays: the callback date goes through the timezone-aware parseCallbackDateToUtc, visit_date does not. Moving the conversion to our side would mean knowing every market's timezone at the egress point. The operator ruled it outside CASARA's scope — a contract-boundary call. It was recorded only in a session memory note: there is no ticket, no shared artefact and no confirmation from the CRM side, so the date is the note's, not the conversation's, and the counterparty may not know this decision exists.",
    tags: ["crm", "contract", "timezone", "integrations", "automations"],
    events: [
      {
        type: "consequence_observed",
        occurredAt: "2026-07-15T09:56:35Z",
        body: "Diagnosis of the Chile visit case in pro records the gotcha as a side finding: outcome.visit_date stores 11:00 Chile time as 11:00Z, offset not applied. The reported delay itself turned out to be the automations drain backlog, not this.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-16T07:37:03Z",
        body: "Operator's call: not ours. We send UTC, the CRM must interpret it. The payload is not touched.",
      },
    ],
    evidence: [
      {
        kind: "document",
        title: "Casara session note, 2026-07-16 morning (nahuali episode_1784187423916_1)",
        excerpt:
          "Bug de hora UTC hacia CRM: el usuario decidió que NO es nuestro — enviamos UTC, el CRM debe interpretarla.",
        occurredAt: "2026-07-16T07:37:03Z",
      },
      {
        kind: "document",
        title: "Pro diagnosis of task tsk-mrjfitwp2771… (nahuali episode_1784109395617_1)",
        excerpt:
          "Gotcha extra: outcome.visit_date guarda 11:00 hora Chile como 11:00Z (offset no aplicado).",
        occurredAt: "2026-07-15T09:56:35Z",
      },
      {
        kind: "document",
        title:
          "Unconverted egress path: vala-analysis.ts parseDateString (naive new Date(y,m,d,h,min)) → outcomes.visit_date (timestamptz) → drizzle-adapter.ts:852 toIsoOrNull → ExternalActionPayload.ExtractedData.VisitDate (packages/types/src/automations.ts:428)",
      },
    ],
  },
  {
    key: "drain-priority-lane",
    title: "Reserve a bounded priority lane for human reviews in the automation drain",
    type: "architecture",
    statement:
      "Each claim round of the automation drain reserves up to 20 slots for TASK_MARKED_REVIEWED candidates and fills the rest global-FIFO; rounds chain until the queue is dry or a 45s wall-clock budget is spent, on a 300s lease, with every knob overridable through optional AUTOMATIONS_DRAIN_* env vars.",
    context:
      "The drain was a single FIFO batch of 50 per tick (~3,000/h) on a 120s lease. The investigation of 2026-07-16, opened by a customer complaint about a delayed automation in pro, measured near-daily enqueue storms peaking at 17.6k/h, human reviews waiting up to 6.6h behind a 44k TASK_FINISHED backlog on 14-07, 7.5% of volume re-claimed because leases expired mid-batch, and a leak in orphan recovery that had left 192 permanently unclaimable zombie candidates in pro since 23-06. The operator chose the D+A+C package (plug the zombie leak, bounded review lane, budget loop with a 300s lease) over alternative B (batch 150 + lease via env var, the smaller reversible diff), and chose to leave the 192 existing zombies untouched rather than run data surgery in pro. The 20-slot cap is deliberate so a storm of reviews cannot starve the FIFO lane, and wrangler.toml was left untouched by shipping the recommended values as code defaults. Limitation accepted and written down in the investigation report before deciding: inside a storm made of reviewed rows themselves an individual human review still competes FIFO with the bulk; telling them apart would need an origin marker at enqueue (RPCs plus a schema change), scoped out as T2 work. Decided in-session with the operator; the reasoning lives in a local gitignored draft and in the commit body, not in any shared document.",
    tags: ["automations", "scheduler", "drain", "performance", "production"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-16T09:28:00Z",
        body: "Operator picks the D+A+C package over alternative B and rules that the 192 existing zombie candidates stay as they are — only future ones are prevented.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-16T10:54:14Z",
        body: "PR #435 merged into develop: two-lane atomic claim in one CTE, budget loop, lease raised 120s -> 300s, skipIds guard, and orphan recovery at the attempt ceiling now marks the candidate failed (visible) instead of requeueing an unclaimable pending zombie. Judgment Day round 1 added migration 0020, a partial index on (created_at) for live rows so the FIFO lane is not served by a sort.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-16T12:01:18Z",
        body: "Promoted staging -> main (PR #439) and released to pro as v0.42.0, inside the cold-deploy window of that day.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-16T12:35:00Z",
        body: "Controlled test in pro (12:19-12:30 UTC, authorised by the operator, synthetic candidates against inactive automations only): a review queued at position 501/501 behind a 500-row TASK_FINISHED storm was processed on the very first tick, 29s latency; storm fully drained, failed=0, no new zombies. Capacity datum: under real afternoon load each round of 50 cost ~165s, so the budget loop settles at one round per tick — the old 120s lease would have expired mid-batch, the 300s lease absorbs it with 1.8x margin.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-25T08:13:00Z",
        body: "The daily monitor went red on human reviews only: 3,090 TASK_MARKED_REVIEWED candidates processed, p50 1,873s, max 3,605s (previous days p50 33-40s, max 68-315s), with no loss (failed=0). Cause is the limitation accepted at decision time: batchToggleReview (apps/app/src/actions/tasks.ts:4363) enqueues one candidate per task, so bulk review marking overflows the 20-slot lane and the excess competes in global FIFO.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "a6cb2d6",
        title: "fix(core): drain automations with priority lane and budget loop",
        excerpt:
          "Near-daily enqueue storms (up to 17.6k/h in pro) buried human reviews for hours behind bulk TASK_FINISHED backlogs, expired leases mid-batch (7.5% of volume re-claimed), and the orphan-recovery path leaked permanently-unclaimable pending rows (192 zombie candidates in pro).",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "b5ad70b",
        title: "fix(db): partial live-rows index for the drain FIFO claim (migration 0020)",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#435",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/435",
        title: "fix(core): drain automations with priority lane and budget loop",
      },
      {
        kind: "document",
        title:
          "Internal investigation: automation drain — cost, risks and consequences (docs/drafts/investigacion-drain-automatismos-2026-07-16.md; local, gitignored)",
        excerpt:
          "What none of these fixes solves: inside a reviewed storm, an individual human review still queues FIFO with the bulk. Distinguishing them would require marking the origin (single vs bulk) at enqueue — schema/contract change, T2, only if the business asks.",
      },
    ],
  },
  {
    key: "daily-monitor-gchat",
    title: "Post a daily production health report to Google Chat",
    type: "process",
    statement:
      "A GitHub Actions workflow runs a dependency-free Bun script against pro through the SELECT-only casara_monitor_ro role and posts a green/amber/red card of health signals to a Google Chat webhook, keeping day-over-day snapshots as JSON on the orphan monitor-data branch.",
    context:
      "There was no daily visibility on pro beyond opening the DB by hand. The operator defined the content signal by signal and chose the webhook to land in his own personal Google Workspace space, deliberately without the PO for now. Deep technical checks (schema drift, zombie candidates) were pulled out of the daily card before merging and left to an on-demand script, so the card carries business-facing signals with task ids. The orphan monitor-data branch was chosen so that committing a snapshot every day keeps the repo active and GitHub does not auto-disable the scheduled workflow after 60 days. The credential is a purpose-made read-only role in pro with five explicit RLS policies, because a new role without a policy sees zero rows on RLS-enabled tables; writes were verified to be denied. The PR was merged straight into main because scheduled workflows only run from the default branch (same reason as the BACKMERGE_TOKEN fix, PR #387). Operating and teardown instructions live in a local, gitignored runbook — nothing about this is written in a shared document.",
    tags: ["monitoring", "observability", "ci", "security", "production"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-17T00:00:00Z",
        body: "Agreed in session that morning: content defined signal by signal by the operator, Google Chat webhook on his personal Workspace space, without the PO for now. The exact time of the conversation was never recorded — only the day.",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-17T08:35:01Z",
        body: "Scope narrowed by the operator inside the same PR: schema drift and zombie candidates moved out of the daily card into the on-demand script (7ed4380), then stuck analysis, human-review latency and drain health put back (2ea12c1). The merged card ships 8 signals, not the 9 of the first commit.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-17T08:39:42Z",
        body: "PR #442 merged straight into main, cron at 07:03 UTC. Debut run (manual dispatch) green in 18s, report delivered to the space and snapshot committed to monitor-data.",
      },
      {
        type: "consequence_observed",
        occurredAt: "2026-07-21T06:56:56Z",
        body: "The report started arriving late: GitHub's schedule event drifted 1h52 on 18-07, 2h07 on 19-07 and 3h16 on 20-07, with createdAt == startedAt (late emission, not runner queueing). Triggered the decision to dispatch the workflow from a Cloudflare cron instead.",
      },
      {
        type: "clarified",
        occurredAt: "2026-07-22T07:23:36Z",
        body: "Report iterated over the following days without changing the decision: monospace detail of non-tolerated errors with entity-id grouping and links to affected tasks (PR #450), honest signal semantics, and a DB-connections signal (PR #455). The card now carries 11 signals.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "19503d7",
        title: "ci(core): daily production monitor to Google Chat",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "7ed4380",
        title: "ci(core): monitor scope per operator — business signals with task ids",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#442",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/442",
        title: "ci(core): daily production monitor to Google Chat (merged into main directly)",
      },
      {
        kind: "document",
        title:
          "Runbook: daily monitor to Google Chat — operation, credentials and teardown (docs/RUNBOOK-daily-monitor-gchat.md; local, gitignored)",
        excerpt:
          "Rol de BD: casara_monitor_ro. LOGIN + GRANT SELECT sobre logs, tasks, automations, automation_executions, automation_trigger_candidates. Como esas tablas tienen RLS activo, el rol lleva 5 políticas propias monitor_ro_select (FOR SELECT ... USING (true)) — sin ellas vería cero filas. Verificado en su creación: los UPDATE le dan permission denied.",
      },
      {
        kind: "document",
        title:
          "On-demand post-deploy monitoring checks (docs/drafts/monitoreo-post-deploy-2026-07-17.md; local, gitignored)",
      },
    ],
  },
  {
    key: "monitor-trigger-worker",
    title: "Trigger the daily monitor from a Cloudflare cron, not from GitHub's schedule event",
    type: "architecture",
    statement:
      "A minimal Cloudflare Worker (casara-monitor-trigger) with two UTC crons, 06:00 and 07:00, dispatches the daily-monitor workflow on whichever tick lands at 08:00 Europe/Madrid, authenticating with the fine-grained GH_DISPATCH_TOKEN PAT; the workflow's own schedule block was removed on purpose.",
    context:
      "GitHub Actions' schedule event is best-effort and drifted 1-3h late three days running (18-07 +1h52, 19-07 +2h07, 20-07 +3h16), with createdAt == startedAt proving GitHub emitted the event late rather than the runner queueing. Cloudflare crons fire with second-level precision, so the trigger moved outside GitHub and the workflow was left with workflow_dispatch only. Two UTC crons instead of one because a Worker cron cannot be timezone-aware: the handler checks the Madrid hour and only the tick that lands at 08:00 local actually dispatches, which covers both DST periods without touching anything at the clock change. Accepted recurring cost: a second expiring fine-grained PAT to rotate, the same pattern as BACKMERGE_TOKEN. Removing the schedule block only takes effect once it reaches main (the default branch), so a duplicate drifting run kept firing until the promotion landed. The workflow file carries an explicit comment telling future readers not to re-add the schedule.",
    tags: ["monitoring", "ci", "cloudflare", "scheduling", "ops"],
    events: [
      {
        type: "decided",
        occurredAt: "2026-07-21T06:56:56Z",
        body: "Drift diagnosed and the fix chosen: dispatch the workflow via workflow_dispatch from a precise external cron (a Cloudflare Worker) instead of relying on GitHub's schedule.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-21T07:53:04Z",
        body: "Worker deployed and tested end to end before committing anything: secret GH_DISPATCH_TOKEN set (fine-grained PAT, Actions read/write on this repo only), a temporary 07:51 UTC cron dispatched the workflow within 6s, the run went green and the report landed in Chat; then reverted to the definitive 06:00/07:00 UTC crons.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-21T08:04:19Z",
        body: "PR #445 merged into develop: trigger-worker sources under scripts/monitoring/trigger-worker/ and the schedule block removed from daily-monitor.yml.",
      },
      {
        type: "implemented",
        occurredAt: "2026-07-21T08:32:28Z",
        body: "Promoted staging -> main (PR #447). Only from this point does the schedule removal take effect and the duplicate drifting run stop.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "337c900",
        title: "ci(core): dispatch daily monitor from Cloudflare cron at 08:00 Madrid",
        excerpt:
          "GitHub Actions' schedule event is best-effort and was drifting 1-3h late (Jul 18 +1h52, Jul 19 +2h07, Jul 20 +3h16; createdAt == startedAt, so the delay is GitHub emitting the event late, not runner queueing).",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#445",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/445",
        title: "ci(core): dispatch daily monitor from Cloudflare cron at 08:00 Madrid",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#447",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/447",
        title: "Promote staging to main — takes the schedule removal into effect",
      },
    ],
  },
  {
    key: "lost-callbacks-write-off",
    title: "Write off the 11 callbacks lost to the 2026-07-23 deadlocks",
    type: "agreement",
    statement:
      "The 11 follow-up callbacks lost to 40P01 deadlocks on the night of 2026-07-23 (4 in COL_No answer, 7 in CHL_No answer) and the orphan candidate 7a90930e are written off; the affected contacts stay identified in the local status hub in case the business reverses the call.",
    context:
      "Every one of the 11 executions died as a deadlock victim inside rpc_create_task_for_lead: two concurrent executions creating subcampaigns and tasks on the same root campaign. Postgres rolled the victim back entirely and the engine recorded the error without retrying, so the follow-up lead and task were silently lost. The deadlock surface had grown when the six pro automations moved to TASK_FINISHED, because per-task triggering means simultaneous completions. Verified in pro that the deterministic led-aut-* leads do not exist and no later lead recovered them. The operator made the call right after the retry fix reached pro (PR #477, 06:54 UTC on 24-07): recovering them would have meant manual re-injection following the May recov- playbook, with a real risk of calling contacts who had already been contacted. Decided while knowing that the previous day's claim had been mis-scoped: the '26 historical decision=error rows are all 40P01' finding covered only the rpc_create_task_for_lead class (26+11 = 37, exact); the real total is 355 rows, of which about 318 belong to a different class (plain Failed query on simple SELECTs/UPDATEs, connection/infra failures consistent with session-pooler EMAXCONNSESSION) that the retry fix does not cover — a front left explicitly open. Case closed; nothing about it is written outside a memory episode and the local status hub.",
    tags: ["automations", "incident", "production", "leads", "deadlock"],
    events: [
      {
        type: "consequence_observed",
        occurredAt: "2026-07-24T06:38:11Z",
        body: "Investigation in pro confirms the loss: 4 deadlocks in COL_No answer between 20:36 and 22:09 UTC on 23-07 (campaign COL_AGENTEIA_260723) and 7 more in CHL_No answer between 22:14 and 22:39 (CHL_AGENTEIA_260723), which the per-automation view had hidden. Same pass corrects the scope of the previous day's error-class claim: 355 total decision=error rows, ~318 of an infra class the retry does not cover.",
      },
      {
        type: "decided",
        occurredAt: "2026-07-24T07:04:06Z",
        body: "Operator writes off the 11 callbacks and the orphan candidate 7a90930e rather than re-injecting them manually; the affected contacts are left identified in the status hub in case the business changes its mind. Case closed.",
      },
    ],
    evidence: [
      {
        kind: "commit",
        provider: "github",
        externalRef: "5df4e12",
        title: "fix(scheduler): retry transient deadlocks in automation lead+task action",
        excerpt:
          "Postgres rolls the victim back entirely and the engine recorded the error without retrying: the follow-up lead+task was silently lost.",
      },
      {
        kind: "commit",
        provider: "github",
        externalRef: "10aac14",
        title: "fix(scheduler): retry deadlocks in createAndActivate too; truthful TX docs",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#475",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/475",
        title: "fix(scheduler): retry transient deadlocks in automation actions",
      },
      {
        kind: "pull_request",
        provider: "github",
        externalRef: "#477",
        urlRef: "https://github.com/A360-AI-Platform/casara/pull/477",
        title: "Promote staging to main: deadlock retry in automation actions (pro at 06:54 UTC)",
      },
      {
        kind: "document",
        title:
          "Casara status hub entry, 2026-07-24: 11 lost callbacks verified against pro, contacts identified, case closed (html-artifacts/casara-status.html; local)",
      },
    ],
    participants: [
      {
        displayName: "Adonay Rodriguez",
        organization: "Atlax",
        role: "decider",
      },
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
      // Same reasoning as backfill-casara.ts: the real work items are not on file, so the
      // seed keeps the `slug` kind and each decision uses its own key as unit of work.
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
    // A participant with no name is the person keeping the record: the table requires an
    // identity (user, external party or name), and "decider, unnamed" means the owner.
    // `organization` has no column of its own yet — external parties are a table this
    // backfill does not create — so it rides along in the display name where it exists.
    const isOwner = p.isOwner || !p.displayName;
    const displayName =
      p.displayName && p.organization ? `${p.displayName} (${p.organization})` : p.displayName;
    const { error: pError } = await db.from("decision_participant").insert({
      decision_id: decision?.id,
      workspace_id: workspaceId,
      user_id: isOwner ? actorId : null,
      display_name: isOwner ? null : displayName,
      role: p.role,
    });
    if (pError) await fail("participant", pError);
  }

  console.log(`+ DEC-${decision?.number} ${spec.title}`);
}

// Relations.
/** A key from this run, or the title of a decision already on the record. */
async function resolve(keyOrTitle: string): Promise<{ id: string; number: number } | null> {
  const known = refs.get(keyOrTitle);
  if (known) return known;
  const { data } = await db
    .from("decision")
    .select("id, number")
    .eq("workspace_id", workspaceId)
    .eq("title", keyOrTitle)
    .maybeSingle();
  return data ? { id: data.id as string, number: data.number as number } : null;
}

async function relate(fromKey: string, toKey: string, type: string, note?: string) {
  let f = await resolve(fromKey);
  let t = await resolve(toKey);
  if (!f || !t) {
    // Loud on purpose: a relation silently dropped is a hole in the lineage nobody sees.
    console.warn(`? skipped ${type}: ${fromKey} -> ${toKey} (one side not found)`);
    return;
  }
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

// --- relations ---
//
// What makes the register worth reading: the restrictions redesign is the root the whole
// epic hangs from, and the cold deploy is what carried it to production. Two proposed
// relations were dropped as miscast — a July 7th decision cannot depend on a July 24th one,
// and "this incident grew out of that switch" is causality, not a dependency; both are
// written in the context of their own record instead.

await relate(
  "restrictions-deferred-model",
  "campaign-ended-rpcs-versioned-lineage",
  "depends_on",
  "Pre-work A: real lineage had to be deployed before the parent cap could be activated in pro (gate R10).",
);
await relate(
  "restrictions-bypass-tree-cap",
  "restrictions-deferred-model",
  "depends_on",
  "The bypass only means anything as the counterpart of the root-tree cap that model defines.",
);
await relate(
  "postactions-conversion-manual-script",
  "restrictions-deferred-model",
  "depends_on",
  "The script exists because that redesign added the 'Restrictions' scheduler value in migration 0012.",
);
await relate(
  "deferred-history-jsonb",
  "restrictions-deferred-model",
  "depends_on",
  "The history column hangs off automation_deferred_executions, the counted queue that model created.",
);
await relate(
  "callback-hour-slide",
  "restrictions-deferred-model",
  "depends_on",
  "The slide window is derived from that model's drain constants (3 re-deferrals, 4-week TTL).",
);
await relate(
  "cold-deploy-manual-control",
  "restrictions-deferred-model",
  "depends_on",
  "The window exists only to carry the restrictions redesign and its destructive migrations to pre and pro.",
);
await relate(
  "cold-deploy-manual-control",
  "postactions-conversion-manual-script",
  "depends_on",
  "The manual conversion had to run inside the window, between the 0013 and 0014 deploys.",
);
await relate(
  "security-audit-split",
  "cold-deploy-manual-control",
  "depends_on",
  "The six deferred findings were gated on that deploy. It happened on 2026-07-16, so the debt is now overdue.",
);
await relate(
  "monitor-trigger-worker",
  "daily-monitor-gchat",
  "depends_on",
  "Replaces the trigger mechanism only; the workflow, the script, the read-only role and the report are untouched.",
);
await relate(
  "subcampaign-date-clamp",
  "Automation engine derives wave identity from dated campaign names",
  "conflicts_with",
  "The clamp made the dated dedup key a function of the evaluation day, fragmenting cohorts per day — which is what the wave-identity redesign later undid.",
);

console.log("\ndone.");

// --- closing the review findings ---
//
// Three records were left `challenged` by a review finding that the very same PR closed.
// `implemented` is not a transition, so the projection kept them under question and the
// register claimed three open debates that do not exist. What actually happened is a
// reaffirmation: the objection was raised, answered, and the decision stood. DEC-19 keeps
// its overdue `review_by` — the six deferred findings are real debt, but the decision to
// split them is not in dispute.
async function closeChallenge(key: string, occurredAt: string, body: string) {
  const d = refs.get(key);
  if (!d) return;
  const { data: already } = await db
    .from("decision_event")
    .select("id")
    .eq("decision_id", d.id)
    .eq("event_type", "reaffirmed")
    .gte("occurred_at", occurredAt)
    .maybeSingle();
  if (already) return;
  const { error } = await db.from("decision_event").insert({
    decision_id: d.id,
    workspace_id: workspaceId,
    event_type: "reaffirmed",
    body,
    occurred_at: occurredAt,
    actor_kind: "user",
    actor_user_id: actorId,
  });
  if (error) await fail(`closing challenge on ${key}`, error);
  console.log(`^ DEC-${d.number} reaffirmed`);
}

await closeChallenge(
  "restrictions-bypass-tree-cap",
  "2026-07-03T18:00:00Z",
  "Finding closed inside the same PR: campaign-scope NEW_SUBCAMPAIGN is now refused on create, on update and by the wizard's canAdvance, so the bypass cannot re-inject tasks into the tree whose cap fired. The decision stands.",
);
await closeChallenge(
  "callback-hour-slide",
  "2026-07-07T12:00:00Z",
  "Finding closed inside the same PR: the campaignId-fallback branch of resolveFields now passes now/slidePastWithinDays, and the bound was widened to 35 days to cover the worst-case drain. The decision stands.",
);
await closeChallenge(
  "security-audit-split",
  "2026-07-09T18:00:00Z",
  "Review findings closed inside the same PR: the four remaining client-facing mutations got validateCsrfOrigin, and the 0019 baseline was made guarded so it no longer breaks a read-only environment. The split itself is not in dispute — what remains open is the deferred half, which is what review_by tracks.",
);
