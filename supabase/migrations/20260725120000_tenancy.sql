-- 0001 · Tenancy: identity, workspaces, membership, invitations, projects.
-- Contract: docs/design/DESIGN.md §3/§7. Domain tables (decision, events…) land in F1.
--
-- Rules enforced here (and assumed by everything above):
--   · RLS default-deny on every table, policies TO authenticated only.
--   · Helpers are SECURITY DEFINER with pinned search_path (recursion-free membership).
--   · Workspace creation ONLY via create_workspace() RPC (bootstrap of owner membership).
--   · DEC-n numbering is per WORKSPACE → workspace.decision_seq lives here.

-- ============ Enums ============

create type public.workspace_role as enum ('owner', 'admin', 'member', 'viewer');

-- ============ Tables ============

create table public.user_profile (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 200),
  avatar_url   text,
  created_at   timestamptz not null default now()
);

create table public.workspace (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 50),
  name         text not null check (char_length(name) between 1 and 100),
  -- Per-workspace DEC-n counter (contract §3); bumped only by the decision-create
  -- RPC (F1) under a row lock — never writable by clients.
  decision_seq integer not null default 0,
  created_by   uuid not null references public.user_profile (id),
  created_at   timestamptz not null default now()
);

create table public.workspace_member (
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  user_id      uuid not null references public.user_profile (id) on delete cascade,
  role         public.workspace_role not null default 'member',
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.workspace_invitation (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  email        text not null check (position('@' in email) > 1),
  role         public.workspace_role not null default 'member' check (role <> 'owner'),
  token_hash   text not null unique,
  invited_by   uuid not null references public.user_profile (id),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  accepted_at  timestamptz,
  accepted_by  uuid references public.user_profile (id)
);

create unique index workspace_invitation_pending_uq
  on public.workspace_invitation (workspace_id, lower(email))
  where accepted_at is null;

create table public.project (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  slug         text not null
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 50),
  name         text not null check (char_length(name) between 1 and 100),
  description  text,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (workspace_id, slug)
);

create index project_workspace_idx on public.project (workspace_id);
create index workspace_member_user_idx on public.workspace_member (user_id);

-- ============ Helpers (SECURITY DEFINER, pinned search_path) ============

-- Role hierarchy check without policy recursion on workspace_member.
create or replace function public.has_workspace_role(ws uuid, min_role public.workspace_role)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_member m
    where m.workspace_id = ws
      and m.user_id = (select auth.uid())
      and array_position(array['viewer','member','admin','owner']::public.workspace_role[], m.role)
          >= array_position(array['viewer','member','admin','owner']::public.workspace_role[], min_role)
  );
$$;

-- Profiles are visible only inside shared workspaces (critique fix: no global leak).
create or replace function public.shares_workspace(profile_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select profile_id = (select auth.uid())
      or exists (
        select 1
        from public.workspace_member mine
        join public.workspace_member theirs on theirs.workspace_id = mine.workspace_id
        where mine.user_id = (select auth.uid())
          and theirs.user_id = profile_id
      );
$$;

-- Mirror auth.users → user_profile (join authors without touching the auth schema).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- raw_user_meta_data is CLIENT-CONTROLLED (signUp options.data): empty strings must
  -- fall through and oversized names must be truncated, or the profile CHECK aborts the
  -- trigger and the whole signup fails.
  insert into public.user_profile (id, display_name, avatar_url)
  values (
    new.id,
    left(
      coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'user'
      ),
      200
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Workspace creation bootstrap: insert workspace + owner membership atomically.
-- DEFINER because the creator is not yet a member (RLS would reject both inserts).
create or replace function public.create_workspace(p_slug text, p_name text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  insert into public.workspace (slug, name, created_by)
  values (p_slug, p_name, v_uid)
  returning id into v_id;
  insert into public.workspace_member (workspace_id, user_id, role)
  values (v_id, v_uid, 'owner');
  return v_id;
end;
$$;

revoke execute on function public.create_workspace(text, text) from public, anon;
grant execute on function public.create_workspace(text, text) to authenticated;

-- Pin EXECUTE on the policy helpers too (they run with the querying role's privileges;
-- do not rely on the default PUBLIC grant, which Supabase is phasing out for public fns).
revoke execute on function public.has_workspace_role(uuid, public.workspace_role) from public, anon;
grant execute on function public.has_workspace_role(uuid, public.workspace_role) to authenticated;
revoke execute on function public.shares_workspace(uuid) from public, anon;
grant execute on function public.shares_workspace(uuid) to authenticated;

-- ============ Grants ============
-- Table-level grants are the ceiling; RLS policies below are the row filter. UPDATE is
-- granted PER COLUMN so that server-managed columns (workspace.decision_seq, created_by,
-- created_at, invitation.token_hash/accepted_*) are unreachable from clients even where
-- a policy row-matches. Deliberate omissions: no INSERT on workspace (creation only via
-- create_workspace RPC), none on user_profile (auth trigger only), none on
-- workspace_member (membership is written only by RPCs/service role — the invitation
-- flow, never direct inserts), and nothing at all for anon.

grant usage on schema public to authenticated, service_role;

grant select on public.user_profile to authenticated;
grant update (display_name, avatar_url) on public.user_profile to authenticated;

grant select, delete on public.workspace to authenticated;
grant update (name) on public.workspace to authenticated;
-- slug is part of every human permalink (/{ws}/d/DEC-n) → immutable from clients.

grant select, delete on public.workspace_member to authenticated;
grant update (role) on public.workspace_member to authenticated;

grant select, insert, delete on public.workspace_invitation to authenticated;
grant update (role, expires_at) on public.workspace_invitation to authenticated;

grant select, insert, delete on public.project to authenticated;
grant update (slug, name, description, archived_at) on public.project to authenticated;
-- project.workspace_id immutable from clients: a project cannot hop tenants.

grant all on all tables in schema public to service_role;

-- ============ RLS ============

alter table public.user_profile enable row level security;
alter table public.workspace enable row level security;
alter table public.workspace_member enable row level security;
alter table public.workspace_invitation enable row level security;
alter table public.project enable row level security;

-- user_profile
create policy "profiles readable within shared workspaces" on public.user_profile
  for select to authenticated
  using (public.shares_workspace(id));

create policy "own profile update" on public.user_profile
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- workspace (no INSERT policy on purpose: creation goes through create_workspace())
create policy "members read workspace" on public.workspace
  for select to authenticated
  using (public.has_workspace_role(id, 'viewer'));

create policy "admins update workspace" on public.workspace
  for update to authenticated
  using (public.has_workspace_role(id, 'admin'))
  with check (public.has_workspace_role(id, 'admin'));

create policy "owners delete workspace" on public.workspace
  for delete to authenticated
  using (public.has_workspace_role(id, 'owner'));

-- workspace_member (critique fix: members see their own team; viewers do not)
create policy "members read membership" on public.workspace_member
  for select to authenticated
  using (public.has_workspace_role(workspace_id, 'member'));

-- No INSERT policy (nor grant): membership is created only by create_workspace() and by
-- the invitation-acceptance flow (service role). Direct admin inserts would bypass
-- consent and expose the added user's profile via shares_workspace().

create policy "admins update member roles" on public.workspace_member
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'admin') and role <> 'owner')
  with check (public.has_workspace_role(workspace_id, 'admin') and role <> 'owner');

create policy "admins remove members" on public.workspace_member
  for delete to authenticated
  using (public.has_workspace_role(workspace_id, 'admin') and role <> 'owner');
-- Owner transfer and self-leave: dedicated RPCs in F1, not raw table access.

-- workspace_invitation (admin surface only; acceptance runs server-side with service role)
create policy "admins read invitations" on public.workspace_invitation
  for select to authenticated
  using (public.has_workspace_role(workspace_id, 'admin'));

create policy "admins create invitations" on public.workspace_invitation
  for insert to authenticated
  with check (public.has_workspace_role(workspace_id, 'admin'));

create policy "admins update invitations" on public.workspace_invitation
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'admin'))
  with check (public.has_workspace_role(workspace_id, 'admin'));

create policy "admins delete invitations" on public.workspace_invitation
  for delete to authenticated
  using (public.has_workspace_role(workspace_id, 'admin'));

-- project (admins manage projects; every member reads)
create policy "members read projects" on public.project
  for select to authenticated
  using (public.has_workspace_role(workspace_id, 'viewer'));

create policy "admins create projects" on public.project
  for insert to authenticated
  with check (public.has_workspace_role(workspace_id, 'admin'));

create policy "admins update projects" on public.project
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'admin'))
  with check (public.has_workspace_role(workspace_id, 'admin'));

create policy "admins delete projects" on public.project
  for delete to authenticated
  using (public.has_workspace_role(workspace_id, 'admin'));
