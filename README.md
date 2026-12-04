# Dex

> **English** · [Español](README.es.md) — two files kept by hand, in parallel. Changing one
> of them is half a change: edit both, in the same commit.

Decision log with a living timeline: capture decisions where they happen (CLI, agents,
pasted chats, dashboard), link the evidence (commits, PRs, work items, chat excerpts),
and when a trade-off bites months later, walk back to the full thread and argue with
receipts.

**Design (canonical):** [docs/design/DESIGN.md](docs/design/DESIGN.md) — frozen contract
(§3), domain model, capture flows, architecture, phasing. Written in Spanish; research
material in [docs/design/research/](docs/design/research/), also Spanish.
**Running it:** [docs/OPERATOR.md](docs/OPERATOR.md) — local stack, the gate, backups, and
everything that needs credentials.

## Layout

```
apps/web            → Next.js dashboard + the /api/v1 the CLI talks to
packages/core       → @dex/core — the contract as code: enums, state machine, ids,
                      tokens, evidence parsing, shared Zod schemas (single source of truth)
packages/cli        → dex CLI — record, list, search, link, supersede, tie to a unit of
                      work, health, export (`dex --help`)
packages/api-client → typed client for /api/v1
supabase/           → config, SQL migrations, RLS and domain test suites
scripts/            → local stack helpers (env, seed, SQL suites) and importers
```

## Development

```bash
bun install
bun run db:start                    # local Supabase (Docker) + migrations
bun run dev:env                     # writes apps/web/.env.local from `supabase status`
bun run db:seed                     # dev user + "atlax" workspace + the 3 casara cases
bun run --filter '@dex/web' dev     # http://localhost:3100
```

The gate is `bun run ci:local`: `lint`, `typecheck`, `bun test`, `test:db` and `build`, in
that order, stopping at the first failure. `test:db` runs the SQL suites in
`supabase/tests/` and needs the stack up — `psql` is not on the PATH here, so it goes
through `docker exec` on the `supabase_db_dex` container. Since 2026-08-07 the repo has a
remote (`adonay1991/dex`, private), so `.github/workflows/ci.yml` runs on every push and
pull request, in two jobs: `checks` takes lint, typecheck, the suites that need no
database and the build; `db` brings up the full Supabase stack, **seeds it**, and runs the
two guards that assert against real rows. The first run, before that split, was red on
both jobs for want of that seed. What each step is for, how to bring the project up on a
second machine, plus backups and the credentialed work:
[docs/OPERATOR.md](docs/OPERATOR.md).

Conventions: Bun always (never npm/yarn; the `dex` bin is a `.ts` entrypoint and requires
Bun — a compiled distribution comes when the CLI leaves the monorepo) · versions
centralized in the root `catalog:` ·
Supabase JS (HTTP) for **all** runtime data access — no TCP drivers anywhere · code,
dictionary keys and identifiers in English; the interface is read in Spanish and English,
with the language in the URL (`/es/…`, `/en/…`) and the copy in
`apps/web/src/i18n/dictionaries/{en,es}/` · TypeScript pinned to 6.x for now (7.x native
compiler adoption is a deliberate, separate decision).
