-- 0011 · Fix: an agent token could not create a decision at all.
--
-- Migration 0006 shut the door on agents promoting their own captures and swept
-- `proposed` into the same list as `decided`, `challenged`, `reaffirmed` and `reverted`.
-- But `proposed` promotes nothing: it projects to `draft`, which is exactly where the
-- contract wants an agent to leave things. And POST /decisions writes `proposed` as the
-- opening event of every draft — so the policy blocked the one call an agent token
-- exists to make. Found the first time a real agent token was issued; no test caught it
-- because the agent block of api_tokens_test.sql inserted the decision and never its
-- event.
--
-- `proposed` is not harmless everywhere, though: appended to a decision that already has
-- history it would drag a `decided` one back to `draft` — a demotion, which is a
-- transition by another name. So the rule is positional, not categorical: an agent may
-- write `proposed` only as a decision's FIRST event.

create or replace function public.api_may_append_event(
  p_decision uuid,
  p_event_type public.decision_event_type
)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    -- Dashboard sessions (no token claims) and personal tokens are unaffected.
    when (select auth.jwt()) ->> 'token_kind' is distinct from 'agent' then true
    -- The opening event of a capture: allowed precisely because nothing precedes it.
    when p_event_type = 'proposed' then not exists (
      select 1 from public.decision_event where decision_id = p_decision
    )
    else p_event_type not in ('decided', 'challenged', 'reaffirmed', 'reverted')
  end;
$$;

revoke execute on function public.api_may_append_event(uuid, public.decision_event_type)
  from public, anon;
grant execute on function public.api_may_append_event(uuid, public.decision_event_type)
  to authenticated;

drop policy if exists "agent tokens cannot transition decisions" on public.decision_event;

create policy "agent tokens cannot transition decisions" on public.decision_event
  as restrictive for insert to authenticated
  with check (public.api_may_append_event(decision_id, event_type));

-- The old arity has no callers left once the policy above is replaced.
drop function if exists public.api_may_append_event_type(public.decision_event_type);
