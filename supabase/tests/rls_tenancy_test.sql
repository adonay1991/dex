-- RLS isolation test for the tenancy migration. Runs against a local/CI database as
-- a superuser and impersonates `authenticated` users via request.jwt.claims.
-- Everything rolls back at the end. Fails loudly (ON_ERROR_STOP) on any violation.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_tenancy_test.sql

begin;

-- ---- Fixtures (as superuser; RLS bypassed) ----

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev'),
  ('00000000-0000-0000-0000-00000000000c', 'vera@test.dev'); -- viewer in alice's ws

-- the auth trigger created user_profile rows; now two isolated workspaces:
insert into public.workspace (id, slug, name, created_by)
values
  ('00000000-0000-0000-0000-00000000d0f1'::uuid, 'rlstest-a', 'RLS Test A', '00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000d0f2'::uuid, 'rlstest-b', 'RLS Test B', '00000000-0000-0000-0000-00000000000b');

insert into public.workspace_member (workspace_id, user_id, role)
values
  ('00000000-0000-0000-0000-00000000d0f1', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('00000000-0000-0000-0000-00000000d0f1', '00000000-0000-0000-0000-00000000000c', 'viewer'),
  ('00000000-0000-0000-0000-00000000d0f2', '00000000-0000-0000-0000-00000000000b', 'owner');

insert into public.project (workspace_id, slug, name)
values ('00000000-0000-0000-0000-00000000d0f1', 'rlstest-proj', 'RLS Test Project');

-- ---- Impersonate ALICE (owner of w1) ----

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.workspace where slug like 'rlstest-%';
  if n <> 1 then raise exception 'alice must see exactly her test workspace, saw %', n; end if;

  select count(*) into n from public.project where slug like 'rlstest-%';
  if n <> 1 then raise exception 'alice must see exactly 1 test project, saw %', n; end if;

  select count(*) into n from public.workspace_member where workspace_id = '00000000-0000-0000-0000-00000000d0f1';
  if n <> 2 then raise exception 'alice must see the 2 members of w1 only, saw %', n; end if;

  -- profiles: alice + vera (shared ws). Bob must be invisible.
  select count(*) into n from public.user_profile where id in ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c');
  if n <> 2 then raise exception 'alice must see 2 test profiles (self + vera), saw %', n; end if;
  select count(*) into n from public.user_profile where id = '00000000-0000-0000-0000-00000000000b';
  if n <> 0 then raise exception 'bob''s profile leaked across workspaces'; end if;

  -- direct workspace INSERT must be denied (only the RPC bootstraps membership)
  begin
    insert into public.workspace (slug, name, created_by)
    values ('rlstest-sneaky', 'Sneaky', '00000000-0000-0000-0000-00000000000a');
    raise exception 'direct workspace insert must be blocked by RLS';
  exception
    when insufficient_privilege then null; -- expected
  end;
end $$;

-- negative writes: even the OWNER cannot touch server-managed columns nor write membership
do $$
begin
  begin
    update public.workspace set decision_seq = 99 where slug = 'rlstest-a';
    raise exception 'decision_seq must not be writable by clients';
  exception
    when insufficient_privilege then null; -- expected (no column grant)
  end;

  begin
    insert into public.workspace_member (workspace_id, user_id, role)
    values ('00000000-0000-0000-0000-00000000d0f1', '00000000-0000-0000-0000-00000000000b', 'member');
    raise exception 'direct membership insert must be blocked (invitation flow only)';
  exception
    when insufficient_privilege then null; -- expected (no INSERT grant)
  end;
end $$;

-- create_workspace RPC works and bootstraps ownership
do $$
declare v_id uuid; n int;
begin
  v_id := public.create_workspace('rlstest-lab', 'RLS Test Lab');
  select count(*) into n from public.workspace_member
    where workspace_id = v_id and user_id = '00000000-0000-0000-0000-00000000000a' and role = 'owner';
  if n <> 1 then raise exception 'create_workspace must add creator as owner'; end if;
end $$;

-- ---- Impersonate VERA (viewer in w1) ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);

do $$
declare n int;
begin
  -- viewer reads workspace and projects…
  select count(*) into n from public.workspace where slug = 'rlstest-a';
  if n <> 1 then raise exception 'viewer must read her workspace'; end if;
  select count(*) into n from public.project where slug like 'rlstest-%';
  if n <> 1 then raise exception 'viewer must read projects'; end if;

  -- …but does NOT see the member list (min role: member)…
  select count(*) into n from public.workspace_member where workspace_id = '00000000-0000-0000-0000-00000000d0f1';
  if n <> 0 then raise exception 'viewer must not see membership, saw % rows', n; end if;

  -- …and cannot create projects (min role: admin)
  begin
    insert into public.project (workspace_id, slug, name)
    values ('00000000-0000-0000-0000-00000000d0f1', 'hack', 'Hack');
    raise exception 'viewer project insert must be blocked by RLS';
  exception
    when insufficient_privilege then null; -- expected
  end;

  -- invitations are admin-only reading
  select count(*) into n from public.workspace_invitation where workspace_id = '00000000-0000-0000-0000-00000000d0f1';
  if n <> 0 then raise exception 'viewer must not see invitations'; end if;

  -- negative writes: viewer updates/deletes silently affect 0 rows
  update public.workspace set name = 'pwned' where slug = 'rlstest-a';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'viewer updated workspace name (% rows)', n; end if;

  delete from public.project where slug like 'rlstest-%';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'viewer deleted projects (% rows)', n; end if;
end $$;

-- ---- Impersonate BOB (owner of w2, unrelated to w1) ----

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);

do $$
declare n int;
begin
  select count(*) into n from public.workspace where slug = 'rlstest-a';
  if n <> 0 then raise exception 'w1 leaked to bob'; end if;
  select count(*) into n from public.project where slug like 'rlstest-%';
  if n <> 0 then raise exception 'w1 projects leaked to bob'; end if;
  select count(*) into n from public.user_profile
    where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c');
  if n <> 0 then raise exception 'w1 profiles leaked to bob'; end if;

  -- negative cross-tenant writes: 0 rows, silently
  update public.workspace set name = 'pwned' where slug = 'rlstest-a';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'bob updated w1 (% rows)', n; end if;

  delete from public.project where workspace_id = '00000000-0000-0000-0000-00000000d0f1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'bob deleted w1 projects (% rows)', n; end if;
end $$;

-- ---- anon: no grants at all ----

set local role anon;
do $$
begin
  begin
    perform count(*) from public.workspace;
    raise exception 'anon must not read workspace';
  exception
    when insufficient_privilege then null; -- expected
  end;
end $$;

-- ---- authenticated without sub claim: the RPC refuses ----

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
do $$
begin
  begin
    perform public.create_workspace('rlstest-ghost', 'Ghost');
    raise exception 'create_workspace must require auth.uid()';
  exception
    when insufficient_privilege then null; -- expected (42501)
  end;
end $$;

reset role;
select 'RLS tenancy test: PASS' as result;

rollback;
