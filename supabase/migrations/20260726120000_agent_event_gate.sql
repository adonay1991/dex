-- 0006 · Security fix: an agent token could promote its own capture.
--
-- Contract §4.8 says agent captures are born `draft` and only a human promotes them.
-- That gate lived ONLY in POST /decisions: appending a transitional event
-- (`decided`, `challenged`, …) via POST /decisions/:id/events achieved the same
-- promotion, skipped the triage queue, and no policy stopped it — precisely the failure
-- the api_tokens migration warns about in its own header ("forgetting a check in a
-- handler must not escalate privileges").
--
-- The handler now rejects it; this restrictive policy is the net underneath. Agents keep
-- every NON-transitional event: clarified, noted, implemented, consequence_observed,
-- retracted, review_extended — capturing the world is their job, deciding is not.

create or replace function public.api_may_append_event_type(p_event_type public.decision_event_type)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    -- Dashboard sessions (no token claims) and personal tokens are unaffected.
    when (select auth.jwt()) ->> 'token_kind' is distinct from 'agent' then true
    else p_event_type not in ('proposed', 'decided', 'challenged', 'reaffirmed', 'reverted')
  end;
$$;

revoke execute on function public.api_may_append_event_type(public.decision_event_type)
  from public, anon;
grant execute on function public.api_may_append_event_type(public.decision_event_type)
  to authenticated;

create policy "agent tokens cannot transition decisions" on public.decision_event
  as restrictive for insert to authenticated
  with check (public.api_may_append_event_type(event_type));
