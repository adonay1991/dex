-- 0005 · Fix: the append-only trigger also blocked CASCADE deletes, so a decision could
-- never be deleted (the FK cascade to decision_event raised "decision_event is
-- append-only" and aborted the whole statement). That made the sanctioned escape hatch
-- of DESIGN §4.3 — hard-deleting an agent's junk capture — impossible for anyone,
-- including the service role.
--
-- Semantics kept intact: an event can still NEVER be deleted on its own. It only
-- disappears together with its parent decision, which is exactly what a cascade means.

create or replace function public.forbid_event_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and current_setting('dex.allow_redaction', true) = 'on' then
    return new;
  end if;
  -- During a cascade the parent row is already gone: this DELETE is the tail of
  -- `delete from decision`, not an attempt to rewrite history.
  if tg_op = 'DELETE'
     and not exists (select 1 from public.decision d where d.id = old.decision_id) then
    return old;
  end if;
  raise exception 'decision_event is append-only';
end;
$$;
