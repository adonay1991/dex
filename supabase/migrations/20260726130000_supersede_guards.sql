-- 0007 · supersede_decision guards + review_extended CHECK.
--
-- Three defects found reviewing F1–F3, all in the same RPC:
--   1. Superseding an ALREADY terminal decision emitted a second `superseded` event
--      dated now(), so a `reverted` decision silently became `superseded` — the contract
--      (§4.6) says a supersedes relation towards a terminal documents lineage and must
--      NOT re-emit the transition.
--   2. Nothing stopped a cycle (A supersedes B while B already supersedes A), unlike
--      merge_decision which does walk the chain.
--   3. A terminal successor could be recorded as superseding something: linking a dead
--      decision as the "current" one is exactly what the banner then points readers to.
-- Plus the missing CHECK for `review_extended` (the migration header promises the
-- invariants live here, and the Zod refine had no SQL counterpart).

create or replace function public.supersede_decision(
  p_successor uuid,
  p_predecessor uuid,
  p_note text default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ws          uuid;
  v_ws2         uuid;
  v_pred_status public.decision_status;
  v_succ_status public.decision_status;
  v_walk        uuid;
  v_hops        int := 0;
begin
  select workspace_id, status into v_ws, v_succ_status
  from public.decision where id = p_successor;
  select workspace_id, status into v_ws2, v_pred_status
  from public.decision where id = p_predecessor;

  if v_ws is null or v_ws2 is null or v_ws <> v_ws2 then
    raise exception 'both decisions must exist in the same workspace';
  end if;
  if not public.has_workspace_role(v_ws, 'member') then
    raise exception 'membership required' using errcode = '42501';
  end if;
  if v_succ_status in ('superseded', 'reverted', 'merged') then
    raise exception 'the successor is already terminal (%): supersede with a live decision',
      v_succ_status using errcode = 'check_violation';
  end if;

  -- No cycles: walking supersedes/merged_into from the successor must not reach the
  -- predecessor (same shape as merge_decision).
  v_walk := p_successor;
  while v_walk is not null loop
    if v_hops > 0 and v_walk = p_predecessor then
      raise exception 'that supersede would create a cycle' using errcode = 'check_violation';
    end if;
    select coalesce(
             (select r.to_decision_id from public.decision_relation r
              where r.from_decision_id = v_walk and r.relation_type = 'supersedes' limit 1),
             (select d.merged_into_id from public.decision d where d.id = v_walk))
      into v_walk;
    v_hops := v_hops + 1;
    if v_hops > 50 then raise exception 'supersede chain too deep'; end if;
  end loop;

  insert into public.decision_relation
    (workspace_id, from_decision_id, to_decision_id, relation_type, note, created_by)
  values (v_ws, p_successor, p_predecessor, 'supersedes', p_note, (select auth.uid()));

  -- Lineage towards a terminal decision is recorded, never re-transitioned: a `reverted`
  -- decision must stay reverted.
  if v_pred_status in ('superseded', 'reverted', 'merged') then
    insert into public.decision_event
      (decision_id, workspace_id, event_type, body, payload, actor_kind)
    values (
      p_predecessor, v_ws, 'noted',
      coalesce(p_note, 'A later decision supersedes this one (lineage recorded).'),
      jsonb_build_object('system', 'lineage_supersede', 'superseded_by', p_successor),
      'system'
    );
  else
    insert into public.decision_event
      (decision_id, workspace_id, event_type, body, payload, actor_kind)
    values (
      p_predecessor, v_ws, 'superseded', p_note,
      jsonb_build_object('superseded_by', p_successor), 'system'
    );
  end if;
end;
$$;

revoke execute on function public.supersede_decision(uuid, uuid, text) from public, anon;
grant execute on function public.supersede_decision(uuid, uuid, text) to authenticated;

-- The third Zod refine finally mirrored in SQL.
alter table public.decision_event
  add constraint decision_event_review_extended_needs_date
  check (event_type <> 'review_extended' or payload ? 'review_by');
