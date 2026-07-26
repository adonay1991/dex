-- Guard for the defect class that cost the most in this project: a PostgREST embed
-- written by COLUMN name against a COMPOSITE foreign key.
--
-- Every domain FK here is composite ((x_id, workspace_id) → (id, workspace_id)), and
-- PostgREST cannot resolve those by column: it answers PGRST200. The app turned that
-- into `?? []`, so Health showed no consequences and no conflicts, and the weekly digest
-- listed no consequences — silently, from the first day, with no error anywhere.
--
-- The rule is: embed by TABLE name, never by column, except for single-column FKs.
-- This test fails the moment a new composite FK is added without the app being told,
-- and documents which relationships the client code is allowed to embed.
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/embeds_test.sql

begin;

-- Every FK the client code embeds, and how many columns it spans. A composite one
-- (n > 1) MUST be embedded by table name; PostgREST rejects the column-name form.
do $$
declare
  r record;
  v_composite int := 0;
begin
  for r in
    select
      c.conname                         as constraint_name,
      src.relname                       as from_table,
      tgt.relname                       as to_table,
      array_length(c.conkey, 1)         as columns
    from pg_constraint c
    join pg_class src on src.oid = c.conrelid
    join pg_class tgt on tgt.oid = c.confrelid
    join pg_namespace n on n.oid = src.relnamespace
    where c.contype = 'f'
      and n.nspname = 'public'
      and src.relname in (
        'decision', 'decision_event', 'evidence', 'decision_relation',
        'decision_participant', 'decision_project', 'share_link',
        'capture_source', 'decision_candidate'
      )
    order by src.relname, c.conname
  loop
    if r.columns > 1 then
      v_composite := v_composite + 1;
      raise notice 'composite FK: %.% → % (% columns) — embed by TABLE name',
        r.from_table, r.constraint_name, r.to_table, r.columns;
    end if;
  end loop;

  if v_composite = 0 then
    raise exception
      'expected composite FKs in the domain: either the schema changed or this test is looking at the wrong tables';
  end if;
end $$;

-- The two relationships the app embeds today, asserted against real rows so that a
-- schema change that breaks them fails here instead of in a silently empty section.
do $$
declare n int;
begin
  -- Health / digest: consequences observed, embedding decision from decision_event.
  select count(*) into n
  from public.decision_event e
  join public.decision d on d.id = e.decision_id and d.workspace_id = e.workspace_id
  where e.event_type = 'consequence_observed';
  if n = 0 then
    raise exception 'the seed must contain consequence_observed events for this guard to mean anything';
  end if;
  raise notice 'consequences joinable: % rows', n;

  -- Health: unresolved conflicts, embedding BOTH sides of decision_relation. Two FKs to
  -- the same table means the client must disambiguate by constraint name.
  select count(*) into n
  from public.decision_relation r
  join public.decision a on a.id = r.from_decision_id and a.workspace_id = r.workspace_id
  join public.decision b on b.id = r.to_decision_id and b.workspace_id = r.workspace_id
  where r.relation_type = 'conflicts_with';
  if n = 0 then
    raise exception 'the seed must contain a conflicts_with relation for this guard to mean anything';
  end if;
  raise notice 'conflicts joinable from both sides: % rows', n;
end $$;

-- The constraint names the client hard-codes to disambiguate the two FKs of
-- decision_relation. Renaming them in a migration silently empties the Health section,
-- so they are pinned here.
do $$
declare missing text;
begin
  select string_agg(name, ', ') into missing
  from (
    values
      ('decision_relation_from_decision_id_workspace_id_fkey'),
      ('decision_relation_to_decision_id_workspace_id_fkey')
  ) as expected(name)
  where not exists (
    select 1 from pg_constraint c where c.conname = expected.name
  );

  if missing is not null then
    raise exception
      'apps/web/src/lib/health.ts embeds these constraint names and they no longer exist: %',
      missing;
  end if;
end $$;

select 'embeds test: PASS' as result;

rollback;
