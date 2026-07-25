# Dex

Decision log with a living timeline: capture decisions where they happen (CLI, agents,
pasted chats, dashboard), link the evidence (commits, PRs, work items, chat excerpts),
and when a trade-off bites months later, walk back to the full thread and argue with
receipts.

**Design (canonical):** [docs/design/DESIGN.md](docs/design/DESIGN.md) — frozen contract
(§3), domain model, capture flows, architecture, phasing. Research material in
[docs/design/research/](docs/design/research/).

## Layout

```
apps/            → apps/web (Next.js dashboard + API) lands in F1
packages/core    → @dex/core — the contract as code: enums, state machine, ids,
                   tokens, evidence parsing, shared Zod schemas (single source of truth)
packages/cli     → dex CLI (F0 stub; command surface in DESIGN §6.1)
packages/api-client → typed client for /api/v1 (F0 stub)
supabase/        → config, SQL migrations, RLS tests
```

## Development

```bash
bun install
bun run ci:local     # lint + typecheck + tests
bun run db:start     # local Supabase (Docker) + migrations
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  -v ON_ERROR_STOP=1 -f supabase/tests/rls_tenancy_test.sql
```

Conventions: Bun always (never npm/yarn; the `dex` bin is a `.ts` entrypoint and requires
Bun — a compiled distribution comes when the CLI leaves the monorepo) · versions
centralized in the root `catalog:` ·
Supabase JS (HTTP) for **all** runtime data access — no TCP drivers anywhere · code and
UI copy in English · TypeScript pinned to 6.x for now (7.x native compiler adoption is a
deliberate, separate decision).
