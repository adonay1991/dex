-- 0002 · Domain: decisions, append-only event timeline, evidence, participants,
-- relations, capture inbox, search. Contract: docs/design/DESIGN.md §3/§4.
--
-- Invariants enforced HERE (not in app code):
--   · decision.status/decided_at are projections — recompute_decision_status() is the
--     ONLY writer, and it mirrors @dex/core recomputeStatus (test/transitions.test.ts
--     is the shared spec; supabase/tests/domain_behavior_test.sql re-runs those cases).
--   · decision_event is append-only (no UPDATE/DELETE; redaction via admin RPC only).
--   · DEC-n numbers are assigned by trigger under a workspace row-lock; clients cannot
--     supply number/status/seq/recorded_at/actor_user_id (column-level INSERT grants).
--   · `superseded` and `review_due` events are system-only (policy blocks them; the
--     supersede RPC and the review job run as definer/service and bypass RLS).

create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ============ Enums ============

create type public.decision_type as enum
  ('architecture', 'product', 'agreement', 'workaround', 'process', 'other');

create type public.decision_status as enum
  ('draft', 'decided', 'challenged', 'superseded', 'reverted', 'merged');

create type public.decision_event_type as enum
  ('proposed', 'decided', 'clarified', 'noted', 'implemented', 'consequence_observed',
   'challenged', 'reaffirmed', 'superseded', 'reverted', 'retracted', 'review_extended',
   'review_due');

create type public.actor_kind as enum ('user', 'agent', 'system');

create type public.participant_role as enum ('decider', 'consulted', 'informed', 'affected');

create type public.evidence_kind as enum
  ('commit', 'pull_request', 'work_item', 'chat_excerpt', 'meeting', 'url', 'document');

create type public.decision_relation_type as enum
  ('supersedes', 'depends_on', 'conflicts_with', 'reinstates');

create type public.capture_channel as enum ('cli', 'dashboard', 'extraction', 'api');

create type public.capture_source_kind as enum
  ('chat_paste', 'meeting_notes', 'agent_session', 'document');

create type public.candidate_status as enum
  ('pending', 'accepted', 'merged', 'discarded', 'expired');

-- ============ Composite-FK targets on project ============

alter table public.project add constraint project_id_workspace_uq unique (id, workspace_id);

-- ============ Tables ============

create table public.external_party (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 200),
  organization text,
  created_by   uuid not null references public.user_profile (id),
  created_at   timestamptz not null default now()
);

create unique index external_party_name_uq
  on public.external_party (workspace_id, lower(name));

create table public.decision (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspace (id),
  project_id        uuid not null,
  -- Per-WORKSPACE DEC-n (contract §3); assigned by trigger, never by clients.
  number            integer not null,
  title             text not null check (char_length(title) between 3 and 200),
  statement         text check (char_length(statement) <= 2000),
  context           text,
  decision_type     public.decision_type not null default 'other',
  tags              text[] not null default '{}',
  review_by         date,
  -- ---- projections / server-managed ----
  status            public.decision_status not null default 'draft',
  status_changed_at timestamptz not null default now(),
  decided_at        timestamptz,
  merged_into_id    uuid references public.decision (id),
  captured_via      public.capture_channel not null default 'dashboard',
  created_by        uuid not null references public.user_profile (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (workspace_id, number),
  unique (id, workspace_id),
  foreign key (project_id, workspace_id)
    references public.project (id, workspace_id),
  check (decision_type <> 'workaround' or review_by is not null),
  check (status <> 'merged' or merged_into_id is not null),
  check (merged_into_id is null or merged_into_id <> id)
);

create index decision_project_status_idx on public.decision (project_id, status);
create index decision_workspace_activity_idx on public.decision (workspace_id, updated_at desc);
create index decision_tags_idx on public.decision using gin (tags);
create index decision_review_due_idx on public.decision (review_by)
  where status = 'decided' and review_by is not null;
create index decision_title_trgm_idx on public.decision using gin (title extensions.gin_trgm_ops);

-- Full-text over title+statement+context; config 'simple' (English statements, Spanish
-- queries — stemmers hurt more than help; trigram complements).
alter table public.decision add column search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(title, '') || ' ' || coalesce(statement, '') || ' ' || coalesce(context, ''))
  ) stored;
create index decision_search_idx on public.decision using gin (search_tsv);

-- Additional affected projects (multi-project decisions; single-home stays project_id).
create table public.decision_project (
  decision_id  uuid not null,
  project_id   uuid not null,
  workspace_id uuid not null,
  primary key (decision_id, project_id),
  foreign key (decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade,
  foreign key (project_id, workspace_id) references public.project (id, workspace_id) on delete cascade
);

create table public.decision_event (
  id                uuid primary key default gen_random_uuid(),
  decision_id       uuid not null,
  workspace_id      uuid not null,
  seq               integer not null,
  event_type        public.decision_event_type not null,
  body              text,
  payload           jsonb not null default '{}',
  retracts_event_id uuid,
  occurred_at       timestamptz not null default now(),
  recorded_at       timestamptz not null default now(),
  actor_kind        public.actor_kind not null default 'user',
  actor_user_id     uuid references public.user_profile (id),
  actor_agent       text,
  unique (decision_id, seq),
  unique (id, decision_id),
  foreign key (decision_id, workspace_id)
    references public.decision (id, workspace_id) on delete cascade,
  foreign key (retracts_event_id, decision_id)
    references public.decision_event (id, decision_id),
  check (event_type <> 'retracted' or retracts_event_id is not null),
  check (actor_kind <> 'agent' or actor_agent is not null)
);

create index decision_event_decision_idx on public.decision_event (decision_id, seq);
create index decision_event_search_trgm_idx
  on public.decision_event using gin (body extensions.gin_trgm_ops);

create table public.decision_participant (
  id                uuid primary key default gen_random_uuid(),
  decision_id       uuid not null,
  workspace_id      uuid not null,
  user_id           uuid references public.user_profile (id),
  external_party_id uuid references public.external_party (id),
  display_name      text,
  role              public.participant_role not null default 'consulted',
  foreign key (decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade,
  check (user_id is not null or external_party_id is not null or display_name is not null)
);

create index decision_participant_decision_idx on public.decision_participant (decision_id);

create table public.evidence (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  decision_id  uuid not null,
  event_id     uuid,
  kind         public.evidence_kind not null,
  provider     text,
  external_ref text,
  url          text,
  title        text,
  excerpt      text,
  occurred_at  timestamptz,
  attrs        jsonb not null default '{}',
  created_by   uuid not null references public.user_profile (id),
  created_at   timestamptz not null default now(),
  foreign key (decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade,
  -- pinned evidence must point at an event of the SAME decision
  foreign key (event_id, decision_id) references public.decision_event (id, decision_id),
  check (kind not in ('commit', 'pull_request', 'work_item') or external_ref is not null),
  check (kind <> 'url' or url is not null),
  check (kind <> 'chat_excerpt' or excerpt is not null),
  check (kind not in ('meeting', 'document') or title is not null or occurred_at is not null)
);

create index evidence_decision_idx on public.evidence (decision_id);
create index evidence_lookup_idx on public.evidence (kind, external_ref);

create table public.decision_relation (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null,
  from_decision_id uuid not null,
  to_decision_id   uuid not null,
  relation_type    public.decision_relation_type not null,
  note             text,
  created_by       uuid not null references public.user_profile (id),
  created_at       timestamptz not null default now(),
  check (from_decision_id <> to_decision_id),
  -- conflicts_with is symmetric: stored normalized (lower uuid first)
  check (relation_type <> 'conflicts_with' or from_decision_id < to_decision_id),
  unique (from_decision_id, to_decision_id, relation_type),
  foreign key (from_decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade,
  foreign key (to_decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade
);

create index decision_relation_to_idx on public.decision_relation (to_decision_id);

-- ---- Capture inbox (agent drafts land as decisions; these tables serve extraction) ----

create table public.capture_source (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  project_id   uuid references public.project (id) on delete set null,
  kind         public.capture_source_kind not null,
  raw_text     text not null,
  occurred_at  date,
  submitted_by uuid not null references public.user_profile (id),
  submitted_at timestamptz not null default now(),
  processed_at timestamptz,
  purge_after  timestamptz not null default now() + interval '30 days',
  model        text,
  meta         jsonb not null default '{}'
);

create table public.decision_candidate (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references public.workspace (id) on delete cascade,
  project_id             uuid references public.project (id) on delete set null,
  source_id              uuid not null references public.capture_source (id) on delete cascade,
  status                 public.candidate_status not null default 'pending',
  suggested_title        text not null,
  suggested_statement    text,
  suggested_context      text,
  suggested_type         public.decision_type,
  suggested_participants jsonb not null default '[]',
  suggested_tags         text[] not null default '{}',
  suggested_occurred_at  timestamptz,
  source_excerpt         text not null,
  confidence             numeric(3, 2) check (confidence between 0 and 1),
  resolved_by            uuid references public.user_profile (id),
  resolved_at            timestamptz,
  decision_id            uuid references public.decision (id) on delete set null,
  merged_event_id        uuid references public.decision_event (id) on delete set null,
  check (status <> 'accepted' or decision_id is not null),
  check (status <> 'merged' or merged_event_id is not null)
);

create index candidate_inbox_idx on public.decision_candidate (workspace_id, status)
  where status = 'pending';

-- ============ Projection: recompute_decision_status ============
-- Mirrors @dex/core recomputeStatus byte-for-byte in behavior:
--   merged short-circuit · retraction chains (undo of undo reinstates) ·
--   transitional events ordered by INSTANT (occurred_at, recorded_at, seq).

create or replace function public._retraction_active(
  p_retraction_id uuid,
  p_decision_id uuid,
  p_seen uuid[]
) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p_retraction_id = any (p_seen) then
    return false; -- defensive; cycles cannot occur in an append-only log
  end if;
  return not exists (
    select 1
    from public.decision_event a
    where a.decision_id = p_decision_id
      and a.event_type = 'retracted'
      and a.retracts_event_id = p_retraction_id
      and public._retraction_active(a.id, p_decision_id, p_seen || p_retraction_id)
  );
end;
$$;

create or replace function public.recompute_decision_status(p_decision_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_merged     uuid;
  v_old_status public.decision_status;
  v_new_status public.decision_status;
  v_last       record;
  v_decided_at timestamptz;
begin
  select merged_into_id, status into v_merged, v_old_status
  from public.decision where id = p_decision_id for update;

  if not found then return; end if;

  if v_merged is not null then
    v_new_status := 'merged';
  else
    select e.event_type, e.occurred_at into v_last
    from public.decision_event e
    where e.decision_id = p_decision_id
      and e.event_type in ('proposed', 'decided', 'challenged', 'reaffirmed', 'superseded', 'reverted')
      and not exists (
        select 1 from public.decision_event r
        where r.decision_id = p_decision_id
          and r.event_type = 'retracted'
          and r.retracts_event_id = e.id
          and public._retraction_active(r.id, p_decision_id, array[]::uuid[])
      )
    order by e.occurred_at desc, e.recorded_at desc, e.seq desc
    limit 1;

    if v_last is null then
      v_new_status := 'draft';
    else
      v_new_status := case v_last.event_type
        when 'proposed'   then 'draft'
        when 'decided'    then 'decided'
        when 'challenged' then 'challenged'
        when 'reaffirmed' then 'decided'
        when 'superseded' then 'superseded'
        when 'reverted'   then 'reverted'
      end::public.decision_status;
    end if;
  end if;

  select e.occurred_at into v_decided_at
  from public.decision_event e
  where e.decision_id = p_decision_id
    and e.event_type = 'decided'
    and not exists (
      select 1 from public.decision_event r
      where r.decision_id = p_decision_id
        and r.event_type = 'retracted'
        and r.retracts_event_id = e.id
        and public._retraction_active(r.id, p_decision_id, array[]::uuid[])
    )
  order by e.occurred_at desc, e.recorded_at desc, e.seq desc
  limit 1;

  update public.decision
  set status = v_new_status,
      status_changed_at = case when status is distinct from v_new_status then now() else status_changed_at end,
      decided_at = v_decided_at,
      updated_at = now()
  where id = p_decision_id;

  -- Terminal cascade (contract §4.6): when a decision dies, leave a system note on
  -- decisions that depend on it and on predecessors it superseded.
  if v_old_status is distinct from v_new_status and v_new_status in ('superseded', 'reverted') then
    insert into public.decision_event (decision_id, workspace_id, event_type, body, payload, actor_kind)
    select r.from_decision_id, r.workspace_id, 'noted',
           'A decision this one depends on became ' || v_new_status || '.',
           jsonb_build_object('system', 'dependency_terminal', 'about', p_decision_id),
           'system'
    from public.decision_relation r
    where r.to_decision_id = p_decision_id and r.relation_type = 'depends_on';

    insert into public.decision_event (decision_id, workspace_id, event_type, body, payload, actor_kind)
    select r.to_decision_id, r.workspace_id, 'noted',
           'The decision that superseded this one became ' || v_new_status || '.',
           jsonb_build_object('system', 'successor_terminal', 'about', p_decision_id),
           'system'
    from public.decision_relation r
    where r.from_decision_id = p_decision_id and r.relation_type = 'supersedes';
  end if;
end;
$$;

-- ============ Triggers ============

-- DEC-n assignment + server-managed defaults. DEFINER: bumps workspace.decision_seq,
-- which clients cannot touch (column grants).
create or replace function public.prepare_decision()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  update public.workspace
  set decision_seq = decision_seq + 1
  where id = new.workspace_id
  returning decision_seq into new.number;
  if new.number is null then
    raise exception 'workspace % not found', new.workspace_id;
  end if;
  new.created_by := coalesce(v_uid, new.created_by);
  new.created_at := now();
  new.updated_at := now();
  new.status := 'draft';
  new.status_changed_at := now();
  new.decided_at := null;
  new.merged_into_id := null;
  return new;
end;
$$;

create trigger decision_prepare
  before insert on public.decision
  for each row execute function public.prepare_decision();

-- Header edits bump updated_at; projections stay untouchable (column grants).
create or replace function public.touch_decision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger decision_touch
  before update on public.decision
  for each row execute function public.touch_decision();

-- Event preparation: seq under parent row-lock, recorded_at forced, actor pinned.
create or replace function public.prepare_decision_event()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_status public.decision_status;
  v_last_transition timestamptz;
begin
  select status into v_status from public.decision d where d.id = new.decision_id for update;
  if not found then
    raise exception 'decision % not found', new.decision_id;
  end if;

  -- Temporal legality on terminal decisions (contract §4 / design-critique case B):
  -- HISTORICAL transitional events (earlier than the terminal transition) are recordable
  -- — the projection keeps the terminal status. Present/future transitional events would
  -- resurrect a dead decision and are rejected: reviving = create a successor, never reopen.
  if v_status in ('superseded', 'reverted', 'merged')
     and new.event_type in ('proposed', 'decided', 'challenged', 'reaffirmed', 'reverted') then
    select max(occurred_at) into v_last_transition
    from public.decision_event
    where decision_id = new.decision_id
      and event_type in ('proposed', 'decided', 'challenged', 'reaffirmed', 'superseded', 'reverted');
    if v_last_transition is null or new.occurred_at >= v_last_transition then
      raise exception
        'decision is terminal: record clarifications/consequences, retract, or create a successor'
        using errcode = 'check_violation';
    end if;
  end if;

  select coalesce(max(seq), 0) + 1 into new.seq
  from public.decision_event where decision_id = new.decision_id;
  new.recorded_at := now();
  if new.actor_kind in ('user', 'agent') then
    new.actor_user_id := coalesce(v_uid, new.actor_user_id);
  end if;
  if new.actor_kind = 'user' and new.actor_user_id is null then
    raise exception 'user events require an authenticated actor';
  end if;
  return new;
end;
$$;

create trigger decision_event_prepare
  before insert on public.decision_event
  for each row execute function public.prepare_decision_event();

-- Append-only: no UPDATE/DELETE ever, except the sanctioned redaction path (GUC set
-- exclusively by redact_decision_event()).
create or replace function public.forbid_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and current_setting('dex.allow_redaction', true) = 'on' then
    return new;
  end if;
  raise exception 'decision_event is append-only';
end;
$$;

create trigger decision_event_immutable
  before update or delete on public.decision_event
  for each row execute function public.forbid_event_mutation();

create or replace function public.after_decision_event()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.recompute_decision_status(new.decision_id);
  return null;
end;
$$;

create trigger decision_event_recompute
  after insert on public.decision_event
  for each row execute function public.after_decision_event();

-- ============ RPCs ============

-- Supersede: relation + system event on the predecessor, atomically. DEFINER because
-- `superseded` events are system-only for clients.
create or replace function public.supersede_decision(
  p_successor uuid,
  p_predecessor uuid,
  p_note text default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_ws2 uuid;
begin
  select workspace_id into v_ws from public.decision where id = p_successor;
  select workspace_id into v_ws2 from public.decision where id = p_predecessor;
  if v_ws is null or v_ws2 is null or v_ws <> v_ws2 then
    raise exception 'both decisions must exist in the same workspace';
  end if;
  if not public.has_workspace_role(v_ws, 'member') then
    raise exception 'membership required' using errcode = '42501';
  end if;
  insert into public.decision_relation
    (workspace_id, from_decision_id, to_decision_id, relation_type, note, created_by)
  values (v_ws, p_successor, p_predecessor, 'supersedes', p_note, (select auth.uid()));
  insert into public.decision_event
    (decision_id, workspace_id, event_type, body, payload, actor_kind)
  values (
    p_predecessor, v_ws, 'superseded', p_note,
    jsonb_build_object('superseded_by', p_successor), 'system'
  );
end;
$$;

-- Merge as redirect (contract §4.4): nothing moves; the duplicate points at the survivor.
create or replace function public.merge_decision(p_duplicate uuid, p_into uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_ws2 uuid;
  v_walk uuid;
  v_hops int := 0;
begin
  select workspace_id into v_ws from public.decision where id = p_duplicate;
  select workspace_id into v_ws2 from public.decision where id = p_into;
  if v_ws is null or v_ws2 is null or v_ws <> v_ws2 then
    raise exception 'both decisions must exist in the same workspace';
  end if;
  if not public.has_workspace_role(v_ws, 'member') then
    raise exception 'membership required' using errcode = '42501';
  end if;
  -- no cycles: walking merged_into from the survivor must not reach the duplicate
  v_walk := p_into;
  while v_walk is not null loop
    if v_walk = p_duplicate then
      raise exception 'merge would create a redirect cycle';
    end if;
    select merged_into_id into v_walk from public.decision where id = v_walk;
    v_hops := v_hops + 1;
    if v_hops > 50 then raise exception 'merge chain too deep'; end if;
  end loop;

  update public.decision
  set merged_into_id = p_into, status = 'merged', status_changed_at = now(), updated_at = now()
  where id = p_duplicate;

  insert into public.decision_event (decision_id, workspace_id, event_type, body, payload, actor_kind)
  values
    (p_duplicate, v_ws, 'noted', 'Merged into another decision.',
     jsonb_build_object('system', 'merged_into', 'into', p_into), 'system'),
    (p_into, v_ws, 'noted', 'Another decision was merged into this one.',
     jsonb_build_object('system', 'merged_from', 'from', p_duplicate), 'system');
end;
$$;

-- Redaction: the ONLY sanctioned mutation of an event body (GDPR / leaked secrets).
-- Keeps the skeleton (type, dates, actor); replaces content with an audit placeholder.
create or replace function public.redact_decision_event(p_event_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_hash text;
begin
  select workspace_id into v_ws from public.decision_event where id = p_event_id;
  if v_ws is null then raise exception 'event not found'; end if;
  if not public.has_workspace_role(v_ws, 'admin') then
    raise exception 'admin required' using errcode = '42501';
  end if;
  select encode(extensions.digest(coalesce(body, ''), 'sha256'), 'hex')
    into v_hash from public.decision_event where id = p_event_id;
  perform set_config('dex.allow_redaction', 'on', true);
  update public.decision_event
  set body = '[redacted]',
      payload = payload || jsonb_build_object(
        'redacted', jsonb_build_object(
          'by', (select auth.uid()), 'at', now(), 'reason', p_reason, 'sha256', v_hash))
  where id = p_event_id;
  perform set_config('dex.allow_redaction', 'off', true);
end;
$$;

create or replace function public.redact_evidence_excerpt(p_evidence_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_hash text;
begin
  select workspace_id into v_ws from public.evidence where id = p_evidence_id;
  if v_ws is null then raise exception 'evidence not found'; end if;
  if not public.has_workspace_role(v_ws, 'admin') then
    raise exception 'admin required' using errcode = '42501';
  end if;
  select encode(extensions.digest(coalesce(excerpt, ''), 'sha256'), 'hex')
    into v_hash from public.evidence where id = p_evidence_id;
  update public.evidence
  set excerpt = '[redacted]',
      attrs = attrs || jsonb_build_object(
        'redacted', jsonb_build_object(
          'by', (select auth.uid()), 'at', now(), 'reason', p_reason, 'sha256', v_hash))
  where id = p_evidence_id;
end;
$$;

-- Review job (wired to a cron in F2): decided workarounds past review_by get ONE
-- pending review_due system event (overlay trigger — never a transition).
create or replace function public.emit_review_due()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  r record;
begin
  for r in
    select d.id, d.workspace_id
    from public.decision d
    where d.status = 'decided'
      and d.review_by is not null
      and d.review_by < current_date
      and not exists (
        select 1 from public.decision_event e
        where e.decision_id = d.id
          and e.event_type in ('review_due', 'review_extended', 'reaffirmed')
          and e.recorded_at >= d.review_by::timestamptz
      )
  loop
    insert into public.decision_event (decision_id, workspace_id, event_type, body, actor_kind)
    values (r.id, r.workspace_id, 'review_due', 'Review date passed without revalidation.', 'system');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Search: FTS (simple) + trigram over decisions and event bodies, grouped by decision.
create or replace function public.search_decisions(p_workspace uuid, p_q text)
returns table (decision_id uuid, rank real)
language sql stable security invoker
set search_path = ''
as $$
  select d.id, max(r.rank) as rank
  from public.decision d
  join lateral (
    select greatest(
      ts_rank(d.search_tsv, websearch_to_tsquery('simple', p_q)),
      extensions.similarity(d.title, p_q)
    ) as rank
  ) r on true
  where d.workspace_id = p_workspace
    and (
      d.search_tsv @@ websearch_to_tsquery('simple', p_q)
      or d.title ilike '%' || p_q || '%'
      or exists (
        select 1 from public.decision_event e
        where e.decision_id = d.id and e.body ilike '%' || p_q || '%'
      )
    )
  group by d.id
  order by rank desc nulls last;
$$;

-- ============ Function grants ============

revoke execute on function
  public.recompute_decision_status(uuid),
  public._retraction_active(uuid, uuid, uuid[]),
  public.emit_review_due()
from public, anon, authenticated;

-- jobs (digest cron) run with the service-role client
grant execute on function public.emit_review_due() to service_role;

revoke execute on function
  public.supersede_decision(uuid, uuid, text),
  public.merge_decision(uuid, uuid),
  public.redact_decision_event(uuid, text),
  public.redact_evidence_excerpt(uuid, text),
  public.search_decisions(uuid, text)
from public, anon;

grant execute on function
  public.supersede_decision(uuid, uuid, text),
  public.merge_decision(uuid, uuid),
  public.redact_decision_event(uuid, text),
  public.redact_evidence_excerpt(uuid, text),
  public.search_decisions(uuid, text)
to authenticated;

-- ============ Table grants (ceiling; RLS filters rows) ============

grant select on public.external_party to authenticated;
grant insert (workspace_id, name, organization) on public.external_party to authenticated;
grant update (name, organization) on public.external_party to authenticated;

grant select on public.decision to authenticated;
grant insert (workspace_id, project_id, title, statement, context, decision_type, tags,
              review_by, captured_via)
  on public.decision to authenticated;
grant update (title, statement, context, decision_type, tags, review_by)
  on public.decision to authenticated;
-- number/status/decided_at/merged_into_id/created_*: server-managed, unreachable.

grant select on public.decision_project to authenticated;
grant insert (decision_id, project_id, workspace_id) on public.decision_project to authenticated;
grant delete on public.decision_project to authenticated;

grant select on public.decision_event to authenticated;
grant insert (decision_id, workspace_id, event_type, body, payload, retracts_event_id,
              occurred_at, actor_kind, actor_agent)
  on public.decision_event to authenticated;
-- seq/recorded_at/actor_user_id forced by trigger; no update/delete grants at all.

grant select on public.decision_participant to authenticated;
grant insert (decision_id, workspace_id, user_id, external_party_id, display_name, role)
  on public.decision_participant to authenticated;
grant update (role, display_name, external_party_id) on public.decision_participant to authenticated;
grant delete on public.decision_participant to authenticated;

grant select on public.evidence to authenticated;
grant insert (workspace_id, decision_id, event_id, kind, provider, external_ref, url,
              title, excerpt, occurred_at, attrs)
  on public.evidence to authenticated;
grant delete on public.evidence to authenticated;

grant select on public.decision_relation to authenticated;
grant insert (workspace_id, from_decision_id, to_decision_id, relation_type, note)
  on public.decision_relation to authenticated;
grant delete on public.decision_relation to authenticated;

grant select, delete on public.capture_source to authenticated;
grant insert (workspace_id, project_id, kind, raw_text, occurred_at) on public.capture_source to authenticated;

grant select on public.decision_candidate to authenticated;
grant insert (workspace_id, project_id, source_id, suggested_title, suggested_statement,
              suggested_context, suggested_type, suggested_participants, suggested_tags,
              suggested_occurred_at, source_excerpt, confidence)
  on public.decision_candidate to authenticated;
grant update (status, resolved_by, resolved_at, decision_id, merged_event_id, project_id)
  on public.decision_candidate to authenticated;

grant all on all tables in schema public to service_role;

-- ============ RLS ============

alter table public.external_party enable row level security;
alter table public.decision enable row level security;
alter table public.decision_project enable row level security;
alter table public.decision_event enable row level security;
alter table public.decision_participant enable row level security;
alter table public.evidence enable row level security;
alter table public.decision_relation enable row level security;
alter table public.capture_source enable row level security;
alter table public.decision_candidate enable row level security;

-- Read: workspace viewers, except raw capture material (members only — transcripts).
create policy "viewers read external parties" on public.external_party
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read decisions" on public.decision
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read decision projects" on public.decision_project
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read events" on public.decision_event
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read participants" on public.decision_participant
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read evidence" on public.evidence
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "viewers read relations" on public.decision_relation
  for select to authenticated using (public.has_workspace_role(workspace_id, 'viewer'));
create policy "members read capture sources" on public.capture_source
  for select to authenticated using (public.has_workspace_role(workspace_id, 'member'));
create policy "members read candidates" on public.decision_candidate
  for select to authenticated using (public.has_workspace_role(workspace_id, 'member'));

-- Write: members.
create policy "members create external parties" on public.external_party
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members update external parties" on public.external_party
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'member'))
  with check (public.has_workspace_role(workspace_id, 'member'));

create policy "members create decisions" on public.decision
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members curate decisions" on public.decision
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'member'))
  with check (public.has_workspace_role(workspace_id, 'member'));

create policy "members tag decision projects" on public.decision_project
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members untag decision projects" on public.decision_project
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));

-- Events: members append; `superseded`/`review_due` and the system actor are reserved
-- for definer RPCs and jobs (which bypass RLS).
create policy "members append events" on public.decision_event
  for insert to authenticated
  with check (
    public.has_workspace_role(workspace_id, 'member')
    and event_type not in ('superseded', 'review_due')
    and actor_kind <> 'system'
  );

create policy "members manage participants insert" on public.decision_participant
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members manage participants update" on public.decision_participant
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'member'))
  with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members manage participants delete" on public.decision_participant
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));

create policy "members attach evidence" on public.evidence
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members detach evidence" on public.evidence
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));

-- Relations: `supersedes` only via RPC.
create policy "members relate decisions" on public.decision_relation
  for insert to authenticated
  with check (
    public.has_workspace_role(workspace_id, 'member')
    and relation_type <> 'supersedes'
  );
create policy "members unrelate decisions" on public.decision_relation
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));

create policy "members submit capture sources" on public.capture_source
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members purge capture sources" on public.capture_source
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));

create policy "members create candidates" on public.decision_candidate
  for insert to authenticated with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members resolve candidates" on public.decision_candidate
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'member'))
  with check (public.has_workspace_role(workspace_id, 'member'));
