-- 0000 · No default privileges in public: every grant in this schema is explicit.
--
-- Runs before every other migration on purpose. The grant model of dex (tenancy.sql,
-- "Grants") treats table grants as the ceiling and RLS as the row filter: UPDATE is granted
-- per column so server-managed columns stay unreachable, and anon gets nothing at all. That
-- only holds if a freshly created table starts with NO grants.
--
-- The local Supabase image dex was written against (July 2026) gave none. The image shipped
-- with Supabase CLI 3.4 (Postgres 17.12, found 2026-12-04 on the Mac mini) ships default
-- privileges for role postgres in schema public that grant ALL on every new table, sequence
-- and function to anon, authenticated and service_role. Under them every table of dex was
-- readable and writable grant-wise by anon, and the per-column UPDATE grants were moot because
-- a table-level UPDATE already covered every column. RLS still filtered rows, but the
-- second line of defence was gone, and supabase/tests/api_tokens_test.sql caught it
-- ("api_idempotency must not be readable by authenticated").
--
-- Revoking the defaults here restores the starting point the later migrations assume,
-- whatever the image does. Each migration keeps granting service_role explicitly
-- ("grant all on all tables in schema public to service_role"), as it always did.

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, service_role;
