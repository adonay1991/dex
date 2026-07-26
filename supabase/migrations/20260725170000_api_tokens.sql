-- 0003 · API tokens: the PAT→JWT bridge for the CLI and agents, plus the two
-- server-side guards that ride along with it (idempotency, rate limiting).
-- Contract: docs/design/DESIGN.md §3 (token kinds/scopes) and §7 (API of the CLI).
--
-- Invariants enforced HERE (not in handler code):
--   · A token's plaintext never touches the database — only sha256(token) and the
--     first 10 chars (listing affordance).
--   · Agent tokens (`dexw_`) are workspace-bound and capture-only (CHECK).
--   · Idempotency and rate-limit state are service-role only: they are written by the
--     API with the admin client, before any user identity exists in the request.
--   · Scope and workspace confinement are ALSO enforced in RLS (DESIGN §7: "forgetting
--     a check in a handler must not escalate privileges"). The restrictive policies at
--     the bottom of this file are inert for dashboard sessions — a GoTrue JWT carries
--     no `token_kind`/`workspace_scope` claim, so both helpers short-circuit to true.

-- ============ Tables ============

create table public.api_token (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.user_profile (id) on delete cascade,
  -- Required for `agent` tokens (CHECK below): a dexw_ token never leaves its workspace.
  workspace_id uuid references public.workspace (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 100),
  kind         text not null check (kind in ('personal', 'agent')),
  -- First 10 chars of the plaintext ("dexp_A1b2c") — enough to tell tokens apart in a
  -- list, useless as a credential.
  token_prefix text not null check (char_length(token_prefix) between 5 and 16),
  token_hash   text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes       text[] not null
               check (
                 array_length(scopes, 1) >= 1
                 and scopes <@ array['decisions:read', 'decisions:write', 'capture', 'extract:run']
               ),
  last_used_at timestamptz,
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  -- Contract §3: dexw_ is workspace-scoped and carries exactly the `capture` scope.
  check (kind <> 'agent' or (workspace_id is not null and scopes = array['capture']))
);

create index api_token_user_idx on public.api_token (user_id, created_at desc);
create index api_token_workspace_idx on public.api_token (workspace_id);

-- Replay protection for mutations (`Idempotency-Key`). Keyed by token so one token's
-- key can never resolve another token's decision.
create table public.api_idempotency (
  token_id    uuid not null references public.api_token (id) on delete cascade,
  idem_key    text not null check (char_length(idem_key) between 1 and 255),
  decision_id uuid not null references public.decision (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (token_id, idem_key)
);

-- Fixed-window counters (DESIGN §7: rate limit in Postgres, no extra infrastructure).
create table public.rate_limit_counter (
  token_id     uuid not null references public.api_token (id) on delete cascade,
  bucket       text not null,
  window_start timestamptz not null,
  count        integer not null default 0,
  primary key (token_id, bucket, window_start)
);

-- ============ Rate limit ============
-- Atomic upsert: the INSERT ... ON CONFLICT DO UPDATE is a single statement, so
-- concurrent requests of the same token serialize on the row instead of racing a
-- read-then-write. Returns true while the caller is within the limit.

create or replace function public.check_rate_limit(
  p_token uuid,
  p_bucket text,
  p_limit int,
  p_window_seconds int
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_count  integer;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    raise exception 'limit and window must be positive';
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into public.rate_limit_counter (token_id, bucket, window_start, count)
  values (p_token, p_bucket, v_window, 1)
  on conflict (token_id, bucket, window_start)
  do update set count = public.rate_limit_counter.count + 1
  returning count into v_count;

  -- Opportunistic GC: only on the first hit of a new window, and only for this token.
  if v_count = 1 then
    delete from public.rate_limit_counter
    where token_id = p_token and window_start < v_window - interval '1 hour';
  end if;

  return v_count <= p_limit;
end;
$$;

-- ============ created_by writer for the client-writable domain tables ============
-- evidence, external_party and decision_relation declare `created_by uuid not null`
-- but (correctly) leave it out of their INSERT column grants — it is server-managed.
-- Nothing filled it in, so those inserts could only ever fail with a not-null
-- violation. This is the same trigger shape prepare_decision() already uses; when
-- an explicit value is supplied (the supersede RPC does), it is preserved.

create or replace function public.set_created_by()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.created_by := coalesce((select auth.uid()), new.created_by);
  return new;
end;
$$;

create trigger evidence_set_created_by
  before insert on public.evidence
  for each row execute function public.set_created_by();

create trigger external_party_set_created_by
  before insert on public.external_party
  for each row execute function public.set_created_by();

create trigger decision_relation_set_created_by
  before insert on public.decision_relation
  for each row execute function public.set_created_by();

-- ============ Claim helpers (used by the restrictive policies below) ============
-- Both are STABLE and claim-only: no table access, so they are safe to call from a
-- policy on any table without recursion.

-- True unless the request is an API-token session lacking a write scope.
create or replace function public.api_has_write_scope()
returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when (select auth.jwt()) ->> 'token_kind' is null then true
    else coalesce(((select auth.jwt()) -> 'scopes') ?| array['capture', 'decisions:write'], false)
  end;
$$;

-- True unless the request is a workspace-bound (agent) token aimed elsewhere.
create or replace function public.api_workspace_allowed(ws uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when (select auth.jwt()) ->> 'workspace_scope' is null then true
    else ws::text = ((select auth.jwt()) ->> 'workspace_scope')
  end;
$$;

-- ============ Grants ============
-- api_idempotency / rate_limit_counter get NO grants and NO policies: they are
-- service-role surface only. check_rate_limit is likewise unreachable from clients.

grant select on public.api_token to authenticated;
grant insert (user_id, workspace_id, name, kind, token_prefix, token_hash, scopes, expires_at)
  on public.api_token to authenticated;
-- Only revocation is a client gesture. last_used_at is written by the API middleware
-- with the admin client — granting it here would just let a user falsify telemetry.
grant update (revoked_at) on public.api_token to authenticated;

revoke execute on function public.check_rate_limit(uuid, text, int, int)
  from public, anon, authenticated;
grant execute on function public.check_rate_limit(uuid, text, int, int) to service_role;

revoke execute on function public.api_has_write_scope() from public, anon;
grant execute on function public.api_has_write_scope() to authenticated;
revoke execute on function public.api_workspace_allowed(uuid) from public, anon;
grant execute on function public.api_workspace_allowed(uuid) to authenticated;

grant all on all tables in schema public to service_role;

-- ============ RLS ============

alter table public.api_token enable row level security;
alter table public.api_idempotency enable row level security;
alter table public.rate_limit_counter enable row level security;

create policy "own tokens readable" on public.api_token
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "own tokens creatable" on public.api_token
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (workspace_id is null or public.has_workspace_role(workspace_id, 'member'))
  );

create policy "own tokens revocable" on public.api_token
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Tokens are never deleted (the audit trail of what ran under them stays meaningful):
-- revocation is an UPDATE, so no DELETE grant or policy exists.

-- ---- Restrictive layer for API-token sessions (defense in depth) ----
-- RESTRICTIVE policies AND with the permissive ones already in place: a dashboard
-- session passes them unconditionally, an API-token session must additionally hold a
-- write scope and stay inside its workspace.

create policy "api tokens need a write scope" on public.decision
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.decision_event
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.evidence
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.decision_participant
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.decision_relation
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.decision_project
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
create policy "api tokens need a write scope" on public.external_party
  as restrictive for insert to authenticated
  with check (public.api_has_write_scope());
-- WITH CHECK only, deliberately: a USING clause would make a read-only token's UPDATE
-- match zero rows and succeed silently. Failing loudly is what the API turns into a 403.
create policy "api tokens curate with a write scope" on public.decision
  as restrictive for update to authenticated
  with check (public.api_has_write_scope());

-- Workspace confinement: agent tokens can neither read nor write outside their
-- workspace, whatever the handler asks for.
create policy "api tokens stay in their workspace" on public.workspace
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(id))
  with check (public.api_workspace_allowed(id));
create policy "api tokens stay in their workspace" on public.workspace_member
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.project
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision_event
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.evidence
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision_participant
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision_relation
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision_project
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.external_party
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.capture_source
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
create policy "api tokens stay in their workspace" on public.decision_candidate
  as restrictive for all to authenticated
  using (public.api_workspace_allowed(workspace_id))
  with check (public.api_workspace_allowed(workspace_id));
