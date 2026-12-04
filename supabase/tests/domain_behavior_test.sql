-- Behavioral spec for the domain migration, mirroring packages/core/test/transitions.test.ts
-- through REAL inserts (triggers, grants, RLS, RPCs). Rolls back at the end.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/domain_behavior_test.sql

begin;

-- ---- Fixtures (superuser) ----

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000c', 'vera@test.dev');

insert into public.workspace (id, slug, name, created_by)
values ('00000000-0000-0000-0000-00000000d0e1', 'domtest-ws', 'Domain Test WS', '00000000-0000-0000-0000-00000000000a');

insert into public.workspace_member (workspace_id, user_id, role)
values
  ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000000c', 'viewer');

insert into public.project (id, workspace_id, slug, name)
values ('00000000-0000-0000-0000-00000000d0e2', '00000000-0000-0000-0000-00000000d0e1', 'domtest-proj', 'Domain Test Project');

-- ---- ALICE (member) ----

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

-- numbering + projection basics
do $$
declare v_d1 uuid; v_d2 uuid; v_n1 int; v_n2 int; v_status public.decision_status; v_decided timestamptz;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title, decision_type)
  values ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000d0e2', 'test-unit',
          'First decision', 'architecture')
  returning id, number into v_d1, v_n1;
  if v_n1 <> 1 then raise exception 'first decision must be DEC-1, got %', v_n1; end if;

  select status into v_status from public.decision where id = v_d1;
  if v_status <> 'draft' then raise exception 'new decision must project draft, got %', v_status; end if;

  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d1, '00000000-0000-0000-0000-00000000d0e1', 'decided', '2026-03-04T10:00:00Z');

  select status, decided_at into v_status, v_decided from public.decision where id = v_d1;
  if v_status <> 'decided' then raise exception 'decided event must project decided, got %', v_status; end if;
  if v_decided <> '2026-03-04T10:00:00Z'::timestamptz then
    raise exception 'decided_at must mirror the decided occurred_at, got %', v_decided;
  end if;

  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Second decision')
  returning number into v_n2;
  if v_n2 <> 2 then raise exception 'workspace numbering must be sequential, got %', v_n2; end if;
end $$;

-- clients cannot supply server-managed columns
do $$
begin
  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title, number)
    values ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Forged', 999);
    raise exception 'number must not be client-suppliable';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title, status)
    values ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Forged2', 'decided');
    raise exception 'status must not be client-suppliable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- backdating: historical challenged inserted after a later reaffirmed → decided
do $$
declare v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1'; v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Backdating case') returning id into v_d;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'decided', '2026-01-10T00:00:00Z');
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'reaffirmed', '2026-06-15T00:00:00Z');
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'challenged', '2026-04-02T00:00:00Z'); -- historical, inserted last
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'decided' then
    raise exception 'projection must order by occurred_at (expected decided, got %)', v_status;
  end if;
end $$;

-- mixed UTC offsets order by instant
do $$
declare v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1'; v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Offsets case') returning id into v_d;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'decided', '2026-07-22T13:45:00+02:00'); -- = 11:45Z
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'reverted', '2026-07-22T11:50:00Z');     -- truly later
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'reverted' then
    raise exception 'offsets must compare as instants (expected reverted, got %)', v_status;
  end if;
end $$;

-- retraction chains: undo, then undo the undo
do $$
declare
  v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_reverted uuid; v_r1 uuid; v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Retraction case') returning id into v_d;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'decided', '2026-07-01T00:00:00Z');
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'reverted', '2026-07-02T00:00:00Z') returning id into v_reverted;

  select status into v_status from public.decision where id = v_d;
  if v_status <> 'reverted' then raise exception 'sanity: expected reverted'; end if;

  insert into public.decision_event (decision_id, workspace_id, event_type, retracts_event_id, occurred_at)
  values (v_d, v_ws, 'retracted', v_reverted, '2026-07-02T01:00:00Z') returning id into v_r1;
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'decided' then
    raise exception 'retracting the reverted must project decided, got %', v_status;
  end if;

  insert into public.decision_event (decision_id, workspace_id, event_type, retracts_event_id, occurred_at)
  values (v_d, v_ws, 'retracted', v_r1, '2026-07-02T02:00:00Z');
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'reverted' then
    raise exception 'retracting the retraction must reinstate reverted, got %', v_status;
  end if;
end $$;

-- system-only surface: superseded / review_due / actor system are rejected for clients
do $$
declare v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
begin
  select id into v_d from public.decision where title = 'First decision';
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_d, v_ws, 'superseded');
    raise exception 'clients must not append superseded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_d, v_ws, 'review_due');
    raise exception 'clients must not append review_due';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type, actor_kind)
    values (v_d, v_ws, 'noted', 'system');
    raise exception 'clients must not impersonate the system actor';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.decision_relation (workspace_id, from_decision_id, to_decision_id, relation_type)
    select v_ws, id, v_d, 'supersedes' from public.decision where title = 'Second decision';
    raise exception 'supersedes relation must go through the RPC';
  exception when insufficient_privilege then null;
  end;
end $$;

-- supersede RPC: casara case 1 shape (predecessor challenged → superseded by successor)
do $$
declare
  v_pred uuid; v_succ uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_status public.decision_status; n int;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Drop unique(campaign,contact) on leads')
  returning id into v_pred;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_pred, v_ws, 'decided', '2026-03-04T10:00:00Z');
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at, body)
  values (v_pred, v_ws, 'consequence_observed', '2026-07-23T09:05:00Z', 'Premise disproved: 0/554');
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_pred, v_ws, 'challenged', '2026-07-23T09:10:00Z');

  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Restore same-campaign idempotency')
  returning id into v_succ;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_succ, v_ws, 'decided', '2026-07-23T09:30:00Z');

  perform public.supersede_decision(v_succ, v_pred, 'restored the invariant');

  select status into v_status from public.decision where id = v_pred;
  if v_status <> 'superseded' then raise exception 'predecessor must be superseded, got %', v_status; end if;

  select count(*) into n from public.decision_event
  where decision_id = v_pred and event_type = 'superseded' and actor_kind = 'system';
  if n <> 1 then raise exception 'system superseded event missing on predecessor'; end if;

  select count(*) into n from public.decision_relation
  where from_decision_id = v_succ and to_decision_id = v_pred and relation_type = 'supersedes';
  if n <> 1 then raise exception 'supersedes relation missing'; end if;

  -- posthumous consequence is recordable; status untouched. Dated with now(), never a fixed
  -- date: supersede_decision stamps the predecessor's `superseded` event with now(), so a
  -- fixed "later" date stops being later as soon as the calendar passes it (it did: the
  -- 2026-09-01 below turned this suite red on 2026-12-04).
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_pred, v_ws, 'consequence_observed', now());
  select status into v_status from public.decision where id = v_pred;
  if v_status <> 'superseded' then raise exception 'posthumous consequence must not transition'; end if;

  -- HISTORICAL reaffirmed (before the supersede) is recordable; status stays terminal
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_pred, v_ws, 'reaffirmed', '2026-05-01T00:00:00Z');
  select status into v_status from public.decision where id = v_pred;
  if v_status <> 'superseded' then
    raise exception 'historical transition on terminal must not resurrect, got %', v_status;
  end if;

  -- PRESENT-dated transitional on terminal is rejected: create a successor instead
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
    values (v_pred, v_ws, 'decided', now());
    raise exception 'present-dated transition on terminal must be rejected';
  exception when check_violation then null;
  end;
end $$;

-- merge RPC: redirect model; merged short-circuits forever
do $$
declare
  v_dup uuid; v_into uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Duplicate agreement') returning id into v_dup;
  insert into public.decision_event (decision_id, workspace_id, event_type)
  values (v_dup, v_ws, 'decided');
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Original agreement') returning id into v_into;
  insert into public.decision_event (decision_id, workspace_id, event_type)
  values (v_into, v_ws, 'decided');

  perform public.merge_decision(v_dup, v_into);

  select status into v_status from public.decision where id = v_dup;
  if v_status <> 'merged' then raise exception 'duplicate must project merged, got %', v_status; end if;

  -- posthumous note on the merged duplicate: allowed, status stays merged
  insert into public.decision_event (decision_id, workspace_id, event_type, body)
  values (v_dup, v_ws, 'noted', 'late note');
  select status into v_status from public.decision where id = v_dup;
  if v_status <> 'merged' then raise exception 'merged must short-circuit, got %', v_status; end if;
end $$;

-- workaround review flow: review_due (via job) is an overlay, never a transition
do $$
declare v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1'; v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title, decision_type, review_by)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit',
          'Switch 6 pro automations to TASK_FINISHED', 'workaround', '2026-07-01')
  returning id into v_d;
  insert into public.decision_event (decision_id, workspace_id, event_type, occurred_at)
  values (v_d, v_ws, 'decided', '2026-06-22T11:45:00Z');
end $$;

reset role;

do $$
declare n int; v_status public.decision_status;
begin
  select public.emit_review_due() into n;
  if n < 1 then raise exception 'emit_review_due must emit at least the test workaround, got %', n; end if;
  select public.emit_review_due() into n;
  if n <> 0 then raise exception 'emit_review_due must be idempotent, got %', n; end if;
  select status into v_status from public.decision
  where title = 'Switch 6 pro automations to TASK_FINISHED';
  if v_status <> 'decided' then
    raise exception 'review_due must never transition (got %)', v_status;
  end if;
end $$;

-- workaround without review_by is rejected by the table CHECK
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
begin
  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title, decision_type)
    values ('00000000-0000-0000-0000-00000000d0e1', '00000000-0000-0000-0000-00000000d0e2', 'test-unit',
            'Naked workaround', 'workaround');
    raise exception 'workaround without review_by must be rejected';
  exception when check_violation then null;
  end;
end $$;

-- events are append-only on their own, but a decision CAN be deleted (cascade):
-- the sanctioned escape hatch for an agent's junk capture (§4.3).
do $$
declare v_d uuid; v_ws uuid := '00000000-0000-0000-0000-00000000d0e1'; n int;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'test-unit', 'Junk capture to delete') returning id into v_d;
  insert into public.decision_event (decision_id, workspace_id, event_type)
  values (v_d, v_ws, 'decided');

  -- deleting a single event is still forbidden
  begin
    delete from public.decision_event where decision_id = v_d;
    raise exception 'events must not be deletable on their own';
  exception
    when insufficient_privilege then null;  -- no DELETE grant for clients
    when raise_exception then null;         -- and the trigger backs it up
  end;
end $$;

reset role;

do $$
declare v_d uuid; n int;
begin
  select id into v_d from public.decision where title = 'Junk capture to delete';
  delete from public.decision where id = v_d;  -- service role / admin path
  select count(*) into n from public.decision_event where decision_id = v_d;
  if n <> 0 then raise exception 'cascade must remove the events (% left)', n; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

-- server-managed authorship columns are filled in by triggers, not by the client:
-- they are outside the INSERT grants on purpose, so without the trigger every one of
-- these inserts fails with a not-null violation.
do $$
declare v_ws uuid := '00000000-0000-0000-0000-00000000d0e1'; v_d uuid; v_src uuid;
begin
  select id into v_d from public.decision where title = 'First decision';

  insert into public.evidence (workspace_id, decision_id, kind, external_ref, provider)
  values (v_ws, v_d, 'commit', 'abc1234', 'github');

  insert into public.external_party (workspace_id, name, organization)
  values (v_ws, 'CRM integration team', 'CRM vendor');

  insert into public.capture_source (workspace_id, kind, raw_text)
  values (v_ws, 'chat_paste', 'pasted transcript')
  returning id into v_src;

  insert into public.decision_candidate
    (workspace_id, source_id, suggested_title, source_excerpt, confidence)
  values (v_ws, v_src, 'A candidate', 'verbatim quote', 0.80);

  if (select created_by from public.evidence where decision_id = v_d limit 1)
     <> '00000000-0000-0000-0000-00000000000a' then
    raise exception 'evidence.created_by must be the authenticated user';
  end if;
  if (select submitted_by from public.capture_source where id = v_src)
     <> '00000000-0000-0000-0000-00000000000a' then
    raise exception 'capture_source.submitted_by must be the authenticated user';
  end if;
end $$;

-- search finds by title
do $$
declare n int;
begin
  select count(*) into n
  from public.search_decisions('00000000-0000-0000-0000-00000000d0e1', 'idempotency');
  if n < 1 then raise exception 'search must find the idempotency decision'; end if;
end $$;

-- unit of work (proposal 2026-12-03, C7): optional on a draft, required to accept it, and
-- shaped by the project's kind
do $$
declare
  v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_proj uuid := '00000000-0000-0000-0000-00000000d0e2';
  v_d uuid;
  v_status public.decision_status;
  v_kind public.work_unit_kind;
begin
  insert into public.decision (workspace_id, project_id, title)
  values (v_ws, v_proj, 'Captured before knowing its unit of work') returning id into v_d;

  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_d, v_ws, 'decided');
    raise exception 'accepting a decision without a unit of work must be rejected';
  exception when check_violation then null;
  end;
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'draft' then raise exception 'the rejected acceptance must leave a draft, got %', v_status; end if;

  begin
    update public.decision set work_unit_ref = 'Not A Slug' where id = v_d;
    raise exception 'a slug project must reject a ref that is not kebab-case';
  exception when check_violation then null;
  end;

  update public.decision set work_unit_ref = ' leads-unique-campaign ' where id = v_d;
  select work_unit_kind into v_kind from public.decision where id = v_d;
  if v_kind <> 'slug' then raise exception 'the kind must be snapshotted from the project, got %', v_kind; end if;
  if (select work_unit_ref from public.decision where id = v_d) <> 'leads-unique-campaign' then
    raise exception 'the ref must be stored trimmed';
  end if;

  insert into public.decision_event (decision_id, workspace_id, event_type)
  values (v_d, v_ws, 'decided');
  select status into v_status from public.decision where id = v_d;
  if v_status <> 'decided' then raise exception 'with a unit of work the decision must accept, got %', v_status; end if;

  begin
    update public.decision set work_unit_ref = null where id = v_d;
    raise exception 'an accepted decision must not lose its unit of work';
  exception when check_violation then null;
  end;

  begin
    update public.decision set work_unit_kind = 'azure_devops' where id = v_d;
    raise exception 'the snapshotted kind must not be client-writable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- only ACCEPTING needs a unit of work: discarding or superseding a draft that never got one
-- must keep working — those are the captures triage exists to throw away
do $$
declare
  v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_proj uuid := '00000000-0000-0000-0000-00000000d0e2';
  v_junk uuid;
  v_old uuid;
  v_new uuid;
  v_status public.decision_status;
begin
  insert into public.decision (workspace_id, project_id, title)
  values (v_ws, v_proj, 'Agent capture nobody wants') returning id into v_junk;
  insert into public.decision_event (decision_id, workspace_id, event_type, body)
  values (v_junk, v_ws, 'reverted', 'Discarded in triage');
  select status into v_status from public.decision where id = v_junk;
  if v_status <> 'reverted' then
    raise exception 'discarding a draft without a unit of work must work, got %', v_status;
  end if;

  insert into public.decision (workspace_id, project_id, title)
  values (v_ws, v_proj, 'Draft overtaken before anyone tied it') returning id into v_old;
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, v_proj, 'overtaking-unit', 'The decision that overtook it') returning id into v_new;
  insert into public.decision_event (decision_id, workspace_id, event_type)
  values (v_new, v_ws, 'decided');
  perform public.supersede_decision(v_new, v_old, 'overtaken');
  select status into v_status from public.decision where id = v_old;
  if v_status <> 'superseded' then
    raise exception 'superseding a draft without a unit of work must work, got %', v_status;
  end if;
end $$;

-- "who checked it" comes from the caller, never from what the client writes, and it does not
-- survive a change of reference
do $$
declare
  v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_d uuid;
  v_by text;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, work_unit_verified_by, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'checked-unit',
          'user:00000000-0000-0000-0000-00000000000c', 'Verified by somebody else, allegedly')
  returning id into v_d;
  select work_unit_verified_by into v_by from public.decision where id = v_d;
  if v_by <> 'user:00000000-0000-0000-0000-00000000000a' then
    raise exception 'a forged verifier must be replaced by the caller, got %', v_by;
  end if;

  update public.decision set work_unit_verified_by = 'agent:pretend' where id = v_d;
  select work_unit_verified_by into v_by from public.decision where id = v_d;
  if v_by <> 'user:00000000-0000-0000-0000-00000000000a' then
    raise exception 'a forged agent verifier must be replaced by the caller, got %', v_by;
  end if;

  update public.decision set work_unit_ref = 'another-unit' where id = v_d;
  select work_unit_verified_by into v_by from public.decision where id = v_d;
  if v_by is not null then
    raise exception 'a new reference must lose the old verification, got %', v_by;
  end if;
end $$;

-- an Azure DevOps project takes work item numbers only. The kind is chosen when a project is
-- created; no client may switch it afterwards, so the fixture switches it as superuser.
reset role;
update public.project set work_unit_kind = 'azure_devops' where id = '00000000-0000-0000-0000-00000000d0e2';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare
  v_ws uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_d uuid;
  v_kind public.work_unit_kind;
begin
  begin
    update public.project set work_unit_kind = 'slug' where id = '00000000-0000-0000-0000-00000000d0e2';
    raise exception 'a client must not switch the kind of a project';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title)
    values (v_ws, '00000000-0000-0000-0000-00000000d0e2', 'leads-unique-campaign', 'Slug in an ADO project');
    raise exception 'an azure_devops project must reject a slug';
  exception when check_violation then null;
  end;

  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values (v_ws, '00000000-0000-0000-0000-00000000d0e2', '900245', 'Tied to a work item')
  returning id into v_d;
  select work_unit_kind into v_kind from public.decision where id = v_d;
  if v_kind <> 'azure_devops' then raise exception 'expected azure_devops, got %', v_kind; end if;

  -- an older decision keeps the kind it was recorded with
  select work_unit_kind into v_kind from public.decision where title = 'Captured before knowing its unit of work';
  if v_kind <> 'slug' then raise exception 'switching the project kind must not reinterpret old refs, got %', v_kind; end if;
end $$;

-- ---- VERA (viewer): reads, never writes ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);

do $$
declare n int; v_d uuid;
begin
  select count(*) into n from public.decision where workspace_id = '00000000-0000-0000-0000-00000000d0e1';
  if n < 5 then raise exception 'viewer must read decisions, saw %', n; end if;

  select id into v_d from public.decision where title = 'First decision';
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_d, '00000000-0000-0000-0000-00000000d0e1', 'noted');
    raise exception 'viewer must not append events';
  exception when insufficient_privilege then null;
  end;

  -- capture material is member-only
  select count(*) into n from public.capture_source where workspace_id = '00000000-0000-0000-0000-00000000d0e1';
  if n <> 0 then raise exception 'viewer must not see capture sources'; end if;
end $$;

reset role;
select 'domain behavior test: PASS' as result;

rollback;
