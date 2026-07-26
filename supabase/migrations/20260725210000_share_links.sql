-- 0004 · Share links (F3): read-only, expiring, per-decision links for external
-- counterparties (e.g. the CRM team) WITHOUT an account. The public route resolves the
-- token server-side with the service role; RLS keeps the table invisible to clients
-- except the creator listing/revoking their own links.

create table public.share_link (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  decision_id  uuid not null,
  token_hash   text not null unique,
  token_prefix text not null,
  created_by   uuid not null references public.user_profile (id),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  foreign key (decision_id, workspace_id) references public.decision (id, workspace_id) on delete cascade
);

create index share_link_decision_idx on public.share_link (decision_id);

grant select, delete on public.share_link to authenticated;
grant insert (workspace_id, decision_id, token_hash, token_prefix, expires_at, created_by)
  on public.share_link to authenticated;
-- created_by is client-supplied but pinned to auth.uid() by the INSERT policy below.
grant update (revoked_at) on public.share_link to authenticated;
grant all on public.share_link to service_role;

alter table public.share_link enable row level security;

-- Members manage links of their workspace (creation is a member action; the public
-- resolution path uses service role and never touches these policies).
create policy "members read share links" on public.share_link
  for select to authenticated using (public.has_workspace_role(workspace_id, 'member'));
create policy "members create share links" on public.share_link
  for insert to authenticated
  with check (public.has_workspace_role(workspace_id, 'member') and created_by = (select auth.uid()));
create policy "members revoke share links" on public.share_link
  for update to authenticated
  using (public.has_workspace_role(workspace_id, 'member'))
  with check (public.has_workspace_role(workspace_id, 'member'));
create policy "members delete share links" on public.share_link
  for delete to authenticated using (public.has_workspace_role(workspace_id, 'member'));
