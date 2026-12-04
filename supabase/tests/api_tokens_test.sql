-- Behaviour test for the api_tokens migration: token confinement, the two
-- service-role-only tables, the rate limiter, and the restrictive scope/workspace
-- layer that backs the PAT→JWT bridge. Runs as superuser and impersonates
-- `authenticated` through request.jwt.claims — including the extra claims the API
-- mints (token_kind, scopes, workspace_scope), which is what the policies read.
-- Everything rolls back.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/api_tokens_test.sql

begin;

-- ---- Fixtures ----

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-0000000b0001', 'tokenowner@test.dev'),
  ('00000000-0000-0000-0000-0000000b0002', 'stranger@test.dev');

insert into public.workspace (id, slug, name, created_by)
values
  ('00000000-0000-0000-0000-0000000bb001'::uuid, 'tokenws', 'Token WS',
   '00000000-0000-0000-0000-0000000b0001'),
  ('00000000-0000-0000-0000-0000000bb002'::uuid, 'otherws', 'Other WS',
   '00000000-0000-0000-0000-0000000b0002');

insert into public.workspace_member (workspace_id, user_id, role)
values
  ('00000000-0000-0000-0000-0000000bb001', '00000000-0000-0000-0000-0000000b0001', 'owner'),
  ('00000000-0000-0000-0000-0000000bb002', '00000000-0000-0000-0000-0000000b0002', 'owner'),
  -- the token owner is ALSO a member of the second workspace: an agent token bound to
  -- the first one must still not see it.
  ('00000000-0000-0000-0000-0000000bb002', '00000000-0000-0000-0000-0000000b0001', 'member');

insert into public.project (id, workspace_id, slug, name)
values
  ('00000000-0000-0000-0000-0000000bc001', '00000000-0000-0000-0000-0000000bb001', 'proj', 'Proj'),
  ('00000000-0000-0000-0000-0000000bc002', '00000000-0000-0000-0000-0000000bb002', 'other', 'Other');

insert into public.api_token
  (id, user_id, workspace_id, name, kind, token_prefix, token_hash, scopes, expires_at)
values
  ('00000000-0000-0000-0000-0000000bd001', '00000000-0000-0000-0000-0000000b0001', null,
   'mine', 'personal', 'dexp_aaaaa', repeat('a', 64),
   array['decisions:read', 'decisions:write'], now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000bd002', '00000000-0000-0000-0000-0000000b0002', null,
   'theirs', 'personal', 'dexp_bbbbb', repeat('b', 64),
   array['decisions:read'], now() + interval '1 day');

-- ---- CHECK constraints of the token contract ----

do $$
begin
  -- agent tokens are workspace-bound
  begin
    insert into public.api_token
      (user_id, workspace_id, name, kind, token_prefix, token_hash, scopes, expires_at)
    values ('00000000-0000-0000-0000-0000000b0001', null, 'loose agent', 'agent',
            'dexw_ccccc', repeat('c', 64), array['capture'], now() + interval '1 day');
    raise exception 'an agent token without workspace_id must be rejected';
  exception when check_violation then null;
  end;

  -- …and capture-only
  begin
    insert into public.api_token
      (user_id, workspace_id, name, kind, token_prefix, token_hash, scopes, expires_at)
    values ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000bb001',
            'greedy agent', 'agent', 'dexw_ddddd', repeat('d', 64),
            array['capture', 'decisions:write'], now() + interval '1 day');
    raise exception 'an agent token with extra scopes must be rejected';
  exception when check_violation then null;
  end;

  -- the stored secret is a sha256 hex digest, never anything else
  begin
    insert into public.api_token
      (user_id, name, kind, token_prefix, token_hash, scopes, expires_at)
    values ('00000000-0000-0000-0000-0000000b0001', 'plaintext', 'personal',
            'dexp_eeeee', 'dexp_this-is-the-actual-token', array['capture'],
            now() + interval '1 day');
    raise exception 'token_hash must be rejected unless it is a sha256 hex digest';
  exception when check_violation then null;
  end;

  -- unknown scopes are not storable
  begin
    insert into public.api_token
      (user_id, name, kind, token_prefix, token_hash, scopes, expires_at)
    values ('00000000-0000-0000-0000-0000000b0001', 'invented scope', 'personal',
            'dexp_fffff', repeat('f', 64), array['decisions:delete'],
            now() + interval '1 day');
    raise exception 'scopes outside the contract must be rejected';
  exception when check_violation then null;
  end;
end $$;

-- ---- Rate limiter (definer; the API calls it with the service role) ----

do $$
declare
  v_ok boolean;
begin
  for i in 1..3 loop
    v_ok := public.check_rate_limit('00000000-0000-0000-0000-0000000bd001', 'test', 3, 60);
    if not v_ok then raise exception 'call % of 3 must be within the limit', i; end if;
  end loop;

  v_ok := public.check_rate_limit('00000000-0000-0000-0000-0000000bd001', 'test', 3, 60);
  if v_ok then raise exception 'the 4th call must exceed a limit of 3'; end if;

  -- limits are per (token, bucket): a different bucket starts fresh
  v_ok := public.check_rate_limit('00000000-0000-0000-0000-0000000bd001', 'other', 3, 60);
  if not v_ok then raise exception 'a different bucket must have its own counter'; end if;

  -- …and per token
  v_ok := public.check_rate_limit('00000000-0000-0000-0000-0000000bd002', 'test', 3, 60);
  if not v_ok then raise exception 'a different token must have its own counter'; end if;
end $$;

-- ---- Impersonate the token owner (plain dashboard session: no API claims) ----

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.api_token;
  if n <> 1 then raise exception 'a user must see only their own tokens, saw %', n; end if;

  -- service-role-only tables are unreachable, grant-wise
  begin
    perform 1 from public.api_idempotency;
    raise exception 'api_idempotency must not be readable by authenticated';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.rate_limit_counter;
    raise exception 'rate_limit_counter must not be readable by authenticated';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.check_rate_limit('00000000-0000-0000-0000-0000000bd001', 'test', 60, 60);
    raise exception 'check_rate_limit must not be executable by authenticated';
  exception when insufficient_privilege then null;
  end;

  -- a token can be revoked, but its power can never be edited
  update public.api_token set revoked_at = now()
  where id = '00000000-0000-0000-0000-0000000bd001';

  begin
    update public.api_token set scopes = array['capture']
    where id = '00000000-0000-0000-0000-0000000bd001';
    raise exception 'scopes must not be updatable by clients';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.api_token set expires_at = now() + interval '10 years'
    where id = '00000000-0000-0000-0000-0000000bd001';
    raise exception 'expires_at must not be updatable by clients';
  exception when insufficient_privilege then null;
  end;

  -- and no token can be minted on someone else's behalf
  begin
    insert into public.api_token
      (user_id, name, kind, token_prefix, token_hash, scopes, expires_at)
    values ('00000000-0000-0000-0000-0000000b0002', 'impersonation', 'personal',
            'dexp_99999', repeat('9', 64), array['capture'], now() + interval '1 day');
    raise exception 'a token must not be creatable for another user';
  exception when insufficient_privilege then null;
  end;
end $$;

-- created_by is server-managed on evidence: without the trigger no client could ever
-- attach evidence at all (not-null column, absent from the INSERT grants).
do $$
declare
  v_decision uuid;
  v_created_by uuid;
begin
  insert into public.decision (workspace_id, project_id, work_unit_ref, title, decision_type)
  values ('00000000-0000-0000-0000-0000000bb001', '00000000-0000-0000-0000-0000000bc001', 'test-unit',
          'Evidence must be attachable', 'process')
  returning id into v_decision;

  insert into public.evidence (workspace_id, decision_id, kind, external_ref, provider)
  values ('00000000-0000-0000-0000-0000000bb001', v_decision, 'pull_request', '#470', 'github');

  select created_by into v_created_by from public.evidence where decision_id = v_decision;
  if v_created_by <> '00000000-0000-0000-0000-0000000b0001' then
    raise exception 'evidence.created_by must be stamped with the acting user, got %', v_created_by;
  end if;
end $$;

-- ---- Same user, now through an AGENT token (capture scope, workspace-bound) ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated",' ||
  '"token_kind":"agent","scopes":["capture"],' ||
  '"workspace_scope":"00000000-0000-0000-0000-0000000bb001"}', true);

do $$
declare n int; v_capture uuid;
begin
  -- the second workspace is a membership this user really has — the token still cannot reach it
  select count(*) into n from public.workspace;
  if n <> 1 then raise exception 'an agent token must see exactly its workspace, saw %', n; end if;

  select count(*) into n from public.project;
  if n <> 1 then raise exception 'an agent token must see only its workspace projects, saw %', n; end if;

  -- capture is a write scope: creating inside its own workspace works
  insert into public.decision (workspace_id, project_id, work_unit_ref, title)
  values ('00000000-0000-0000-0000-0000000bb001', '00000000-0000-0000-0000-0000000bc001', 'test-unit',
          'Captured by an agent')
  returning id into v_capture;

  -- A decision without its opening event is half a capture, and asserting only on the
  -- row above is what let migration 0006 ship a policy that made POST /decisions
  -- impossible for the token it was written for. The event is the assertion.
  insert into public.decision_event (decision_id, workspace_id, event_type, body)
  values (v_capture, '00000000-0000-0000-0000-0000000bb001', 'proposed', 'Captured by an agent');

  -- …but only as the FIRST event: appended later it would drag the decision back to draft
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_capture, '00000000-0000-0000-0000-0000000bb001', 'proposed');
    raise exception 'an agent token must not re-propose a decision that already has history';
  exception when insufficient_privilege then null;
  end;

  -- promotion stays a human gesture, whatever the shape of the attempt
  begin
    insert into public.decision_event (decision_id, workspace_id, event_type)
    values (v_capture, '00000000-0000-0000-0000-0000000bb001', 'decided');
    raise exception 'an agent token must not promote its own capture';
  exception when insufficient_privilege then null;
  end;

  -- what an agent IS for: observing the world around a decision
  insert into public.decision_event (decision_id, workspace_id, event_type, body)
  values (v_capture, '00000000-0000-0000-0000-0000000bb001', 'noted', 'Still true a week later');

  -- …but not one row outside it
  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title)
    values ('00000000-0000-0000-0000-0000000bb002', '00000000-0000-0000-0000-0000000bc002', 'test-unit',
            'Captured in the wrong tenant');
    raise exception 'an agent token must not write outside its workspace';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---- Same user, through a READ-ONLY personal token ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated",' ||
  '"token_kind":"personal","scopes":["decisions:read"]}', true);

do $$
declare n int;
begin
  -- no workspace_scope claim ⇒ both memberships are visible again
  select count(*) into n from public.workspace;
  if n <> 2 then raise exception 'a personal token must see every membership, saw %', n; end if;

  -- but a read scope cannot write, even where RLS would otherwise allow it
  begin
    insert into public.decision (workspace_id, project_id, work_unit_ref, title)
    values ('00000000-0000-0000-0000-0000000bb001', '00000000-0000-0000-0000-0000000bc001', 'test-unit',
            'Written without a write scope');
    raise exception 'a read-only token must not create decisions';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.decision set title = 'Rewritten without a write scope'
    where workspace_id = '00000000-0000-0000-0000-0000000bb001';
    raise exception 'a read-only token must not curate decisions';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---- A stranger sees nothing of any of it ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.api_token;
  if n <> 1 then raise exception 'the stranger must see only their own token, saw %', n; end if;

  select count(*) into n from public.api_token
  where id = '00000000-0000-0000-0000-0000000bd001';
  if n <> 0 then raise exception 'another user''s token leaked'; end if;

  begin
    update public.api_token set revoked_at = now()
    where id = '00000000-0000-0000-0000-0000000bd001';
    if found then raise exception 'another user''s token must not be revocable'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

rollback;
