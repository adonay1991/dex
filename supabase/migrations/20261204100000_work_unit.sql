-- 0010 · Unit of work (proposal 2026-12-03, C7).
--
-- Every accepted decision is tied to the unit of work it came out of. What identifies that
-- unit depends on the project:
--   azure_devops → the ADO work item number (Atlax: every change hangs off a ticket);
--   slug         → the harness slug of the unit of work, the same name the worktree, the
--                  branch (feat/<slug>) and the nahuali card use. Personal projects have no
--                  ticketing at all, and the slug already exists in every one of them.
--
-- A draft may exist without one (an agent can capture before knowing where the decision
-- goes). ACCEPTING it — reaching `decided` or `challenged` — requires it, and so does keeping
-- a decision that already had one alive. Discarding a draft (`reverted`), superseding it or
-- merging it never needs one: none of those accepts anything. The rule lives here and not
-- only in the API, so no client can accept around it.

create type public.work_unit_kind as enum ('azure_devops', 'slug');

alter table public.project
  add column work_unit_kind public.work_unit_kind not null default 'slug';

alter table public.decision
  add column work_unit_kind public.work_unit_kind,
  add column work_unit_ref text,
  -- Who checked that the reference exists: "agent:<token name>" or "user:<uuid>". Null means
  -- nobody did, which the UI shows as unverified.
  add column work_unit_verified_by text;

create index decision_work_unit_idx
  on public.decision (workspace_id, work_unit_kind, work_unit_ref)
  where work_unit_ref is not null;

-- Validates the reference against the project's kind, snapshots that kind on the decision
-- (a project switching kind later must not reinterpret old references), keeps the
-- "who checked it" mark honest and enforces the acceptance rule. Fires after
-- decision_prepare and decision_touch (alphabetical order), so on insert it already sees the
-- forced `draft`. SECURITY INVOKER on purpose: it only reads the decision's own project,
-- which every caller allowed to write the decision can already read.
create or replace function public.guard_decision_work_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_kind public.work_unit_kind;
begin
  if new.work_unit_ref is not null then
    new.work_unit_ref := btrim(new.work_unit_ref);
    if tg_op = 'INSERT'
       or new.work_unit_ref is distinct from old.work_unit_ref
       or new.project_id is distinct from old.project_id then
      select p.work_unit_kind into v_kind from public.project p where p.id = new.project_id;
      if v_kind is null then
        raise exception 'the project of this decision is not visible: cannot check its unit of work'
          using errcode = 'insufficient_privilege';
      end if;
      new.work_unit_kind := v_kind;
    end if;

    if new.work_unit_kind = 'azure_devops' and new.work_unit_ref !~ '^[1-9][0-9]{0,9}$' then
      raise exception 'this project ties decisions to Azure DevOps work items: the unit of work must be a work item number, got "%"',
        new.work_unit_ref using errcode = 'check_violation';
    end if;
    if new.work_unit_kind = 'slug'
       and (new.work_unit_ref !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(new.work_unit_ref) > 100) then
      raise exception 'this project ties decisions to the slug of a unit of work (kebab-case, e.g. login-rate-limit), got "%"',
        new.work_unit_ref using errcode = 'check_violation';
    end if;
  else
    new.work_unit_kind := null;
    new.work_unit_verified_by := null;
  end if;

  -- "Who checked it" vouches for ONE reference. A new reference that nobody re-checked in the
  -- same write loses the mark: a verification of 284996 does not cover 284997.
  if tg_op = 'UPDATE'
     and new.work_unit_ref is distinct from old.work_unit_ref
     and new.work_unit_verified_by is not distinct from old.work_unit_verified_by then
    new.work_unit_verified_by := null;
  end if;

  -- The mark is never taken from the client. Any non-null value written by a signed-in caller
  -- (the API sends 'self') means "I checked it" and is replaced by who that caller is: the
  -- agent token's name, or the user. Without a signed-in caller (service role: seeds,
  -- importers) the value is kept, and the CHECK below still pins its shape.
  if new.work_unit_verified_by is not null
     and (tg_op = 'INSERT' or new.work_unit_verified_by is distinct from old.work_unit_verified_by)
     and (select auth.uid()) is not null then
    new.work_unit_verified_by := case
      when (select auth.jwt() ->> 'token_kind') = 'agent'
        then 'agent:' || coalesce((select auth.jwt() ->> 'token_name'), 'unknown')
      else 'user:' || (select auth.uid())::text
    end;
  end if;

  -- Accepting needs a unit of work; so does staying alive once you had one. Not checked on
  -- every update: recompute rewrites status on unrelated events (review_due, notes), and a row
  -- written before this migration must not become uneditable.
  if new.work_unit_ref is null
     and (
       (new.status in ('decided', 'challenged')
          and (tg_op = 'INSERT' or new.status is distinct from old.status))
       or (tg_op = 'UPDATE' and old.work_unit_ref is not null
          and new.status not in ('draft', 'merged'))
     ) then
    raise exception 'an accepted decision needs a unit of work (an Azure DevOps work item or the slug of the work it came from)'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger decision_work_unit
  before insert or update on public.decision
  for each row execute function public.guard_decision_work_unit();

alter table public.decision
  add constraint decision_work_unit_verified_by_shape
  check (work_unit_verified_by is null or work_unit_verified_by ~ '^(agent|user):.+');

-- Column grants: the reference is client-writable (it is curation, like the title); the
-- snapshotted kind is server-managed. work_unit_verified_by is writable only as a signal —
-- whatever a signed-in client writes there, the trigger replaces with who that client is.
grant insert (work_unit_ref, work_unit_verified_by) on public.decision to authenticated;
grant update (work_unit_ref, work_unit_verified_by) on public.decision to authenticated;

-- The kind is chosen when a project is created. Switching it later reinterprets nothing
-- (decisions keep their snapshot), but no screen offers it yet, so no client may do it.
grant insert (work_unit_kind) on public.project to authenticated;
