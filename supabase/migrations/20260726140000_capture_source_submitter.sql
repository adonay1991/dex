-- 0008 · capture_source.submitted_by was never filled in.
--
-- The api_tokens migration added the `set_created_by` trigger to evidence,
-- external_party and decision_relation — the same shape those tables needed — but
-- capture_source names its column `submitted_by` and was left out. It is not in the
-- INSERT grants either (server-managed, correctly), so every client insert failed with
-- a not-null violation: the F2 paste-a-transcript path could not store its source.

create or replace function public.set_submitted_by()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  new.submitted_by := coalesce((select auth.uid()), new.submitted_by);
  return new;
end;
$$;

create trigger capture_source_set_submitted_by
  before insert on public.capture_source
  for each row execute function public.set_submitted_by();
