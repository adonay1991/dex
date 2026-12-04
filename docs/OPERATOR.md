# Operator guide — what only you can do

> **English** · [Español](OPERATOR.es.md) — two files kept by hand, in parallel. Changing
> one of them is half a change: edit both, in the same commit.

Everything in this repo runs locally with no external accounts. The items below are the
ones that need credentials or an outward-facing action, so they are implemented,
env-gated and documented — never executed automatically.

## 1. Local development (no credentials needed)

```bash
bun install
bun run db:start      # local Supabase (Docker)
bun run dev:env       # writes apps/web/.env.local from `supabase status`
bun run db:seed       # dev user + "atlax" workspace + the 3 casara cases
bun run --filter '@dex/web' dev     # http://localhost:3100
# login: adonay@dex.local / dex-local-dev-1
```

The language lives in the URL: a bare address redirects to `/es/…` or `/en/…` — Spanish
unless the browser asks for otherwise, and after that whatever you last read, remembered
in a `dex-locale` cookie. The switch at the bottom of the sidebar navigates to the same
page in the other language. `/api`, `/auth` and the `/d` permalinks carry no language and
are never redirected.

Full gate: `bun run ci:local`. It runs `lint`, `typecheck`, `bun test`, `test:db` and
`build`, in that order, stopping at the first failure. Those are the same checks as
`.github/workflows/ci.yml`, which splits them across two jobs: `checks` for everything
that needs no database, `db` for the full stack — started, seeded, and only then measured.
The workflow ran for the first time on 2026-08-07, the day the repo got a remote, and
failed on both jobs — neither seeded the database that `embeds_test.sql` and
`embeds.test.ts` require, and the guards abort rather than pass over an empty one. Fixed
the same day: green on both jobs since PR #1, `checks` in 51 s and `db` in 2 min 39 s.

Three steps deserve a note:

- **`bun test`** carries `DEX_REQUIRE_DB=1` inside `ci:local`. The embed guard skips
  itself when PostgREST is unreachable, which is right on a laptop with Docker off and
  wrong here: the gate already needs the stack up for `test:db`, so a silent skip would be
  a hole in it. With the variable set, unreachable is a failure. The CI's `db` job sets it
  the same way, through `bun run test:embeds` and `bun run test:api-db` (the `*.db.test.ts`
  files, which drive the API against the seeded database); `bun run test:unit` is the
  mirror image — everything except those files, for the job that has no database.
- **`test:db`** (`scripts/db-test.sh`) needs the local stack up. `psql` is not on the
  PATH, so it reaches the database through `docker exec` on the `supabase_db_dex`
  container; with the stack down it stops with `start it with: bun run db:start` rather
  than a connection error. It first refuses to run if a file in `supabase/migrations/` is
  missing from the database — CI always starts from an empty one, a long-lived local
  stack does not — and then runs every `supabase/tests/*_test.sql`. Each suite is wrapped
  in begin/rollback, so the step leaves no rows behind and can be repeated.
- **`build`** is not redundant with `typecheck`: a `use server` export that is not an
  async function passes lint and typecheck and only breaks when Next.js builds. It builds
  `@dex/web` with the environment in `apps/web/.env.local`, so `bun run dev:env` has to
  have run at least once.

What the gate does not do: it never rebuilds the database from the migrations
(`supabase db reset` does, and it wipes the seed — re-run `bun run db:seed` after), and
there is no browser or end-to-end layer.

## 2. CLI against your local stack

Create a token in the app (workspace settings, `…/settings/tokens`), then:

```bash
bun link --cwd packages/cli          # or run it as: bun packages/cli/src/index.ts
dex login --token dexp_… --api-url http://localhost:3100
dex use atlax/casara
dex "Restore same-campaign idempotency" -t architecture -w "premise disproved" --link PR#470
```

For agent sessions use an **agent token** (`dexw_…`, capture scope, short TTL) — never
your personal PAT. Captures from agent tokens are forced to `draft` and land in
`/{es|en}/{workspace}/triage` for a human gesture.

## 3. Things that need you (nothing here is done automatically)

| What | Why it needs you | How to enable |
|---|---|---|
| **GitHub repo** — **done (2026-08-07)** | Was local-only; now pushed so a second machine can work the repo. | `adonay1991/dex`, **private** — and it must stay private: `scripts/backfill-casara-july.ts` holds 19 internal casara decisions. Created with `gh repo create dex --private --source . --push`. The active gh account is normally the work one (`aguilarte2023`): switch to `adonay1991` for network operations and restore afterwards. |
| **Supabase cloud project** | Production database + backups (Pro plan ≈ $25/mo — free tier has no backups and pauses). | Create the project, then `supabase link --project-ref <ref>` and `supabase db push`. Set the env vars in Vercel. |
| **Vercel deploy** | Hosting + the weekly cron (`apps/web/vercel.json` already declares it: Mondays 07:00 UTC). | `vercel link` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`. |
| **Provider sign-in (Google / Microsoft)** — **deferred, not implemented** | Not a switch: it is code nobody has written. Nothing under `apps/web/src` calls `signInWithOAuth`, so no provider flow can start. `/auth/callback` exists but only finishes a flow something else began, and turning the providers on in the Supabase dashboard changes nothing by itself. | Deferred — you have said you do not need it yet, and email+password is the only way in. To pick it up: add a provider button on `/{es\|en}/login` (`apps/web/src/app/[locale]/login/page.tsx`) calling `supabase.auth.signInWithOAuth({ provider, options: { redirectTo: <origin>/auth/callback } })`, then register client id/secret in each console (Microsoft = `azure`, tenant `common`) and enable the provider in Supabase. |
| **Teams weekly digest** | Needs an incoming-webhook URL from your Teams channel, plus `CRON_SECRET` — without that one `GET /api/cron/digest` answers 401 to everybody, cron included. | Set **both** `TEAMS_WEBHOOK_URL` and `TEAMS_WEBHOOK_WORKSPACE=<slug>`. The global URL is only used for the workspace it names (`teamsWebhookFor`, `apps/web/src/lib/digest.ts`), so setting the URL alone pushes nothing while the endpoint still answers `200` with `"pushedToTeams": false` — a silent no-op. `TEAMS_WEBHOOK_URL_<SLUG>` (slug uppercased, dashes → underscores) is per-workspace and needs no pairing. With no webhook at all the endpoint still returns the markdown for you to paste. |
| **In-app AI extraction** — **not wired** | The key is advertised but read by nothing: `grep -rn ANTHROPIC_API_KEY apps/web/src packages` returns no match. Setting `ANTHROPIC_API_KEY` today changes no behaviour — the extraction endpoint and its UI are unbuilt. | The path that works now is the `dex-extract` skill (`.claude/skills/dex-extract/`): same extraction contract, run through your Claude subscription, drafts recorded via the CLI. Wiring the in-app version is pending work, not a toggle. |
| **JWT secret check** | The CLI API bridges PAT → Supabase JWT with the legacy HS256 secret. | On a fresh cloud project confirm `SUPABASE_JWT_SECRET` exists (Settings → API). If Supabase ever drops it, the fallback is documented in `docs/design/DESIGN.md` §7. |
| **Teams message extension** | Publishing an app package requires tenant admin. | Out of scope for now: the same result is available by pasting into the app (F2 inbox) or running `dex-extract`. |

## 4. Backups — read this before running `supabase db reset`

> **`supabase db reset` deletes every decision you have recorded.** It drops the database
> and replays the migrations; `bun run db:seed` afterwards restores only the dev user, the
> "atlax" workspace and the 3 casara cases — never your own captures. Everything lives in
> the local Docker Postgres (`supabase_db_dex`): there is no cloud project, and the git
> remote carries code, not data — a clone on another machine starts empty. No other copy
> exists. A reset without a dump is unrecoverable. Take the dump below first.

`dex export` is the intended long-term path, but **it is not usable today**: it needs an
API token and `api_token` has 0 rows, and `dex` is not on the PATH (`bun link --cwd
packages/cli` has never run). Until you mint a token in the settings
(`…/settings/tokens`) and link the CLI, the backup that works is a dump straight out of
the container.

### Rescue copy — before any reset

```bash
mkdir -p ~/dex-backups
docker exec supabase_db_dex pg_dump -U postgres -d postgres -Fc > ~/dex-backups/dex-$(date +%F).dump
```

Plus a copy readable with no Postgres at all:

```bash
docker exec supabase_db_dex psql -U postgres -d postgres -At -c "select jsonb_pretty(jsonb_agg(to_jsonb(d) - 'search_tsv' order by d.number)) from decision d" > ~/dex-backups/decisions-$(date +%F).json
```

### Reading a dump back

Restore into a throwaway database and query it there — never over the running stack:

```bash
docker exec supabase_db_dex createdb -U postgres dex_rescue
docker exec -i supabase_db_dex pg_restore -U postgres -d dex_rescue < ~/dex-backups/dex-2026-07-26.dump
docker exec supabase_db_dex psql -U postgres -d dex_rescue -c 'select number, title, status from decision order by number'
docker exec supabase_db_dex dropdb -U postgres dex_rescue
```

`pg_restore` exits 1 and prints ~150 errors about `supabase_admin`, `pgbouncer` and the
`auth`/`storage` schemas — objects owned by roles a plain restore cannot assume. None of
them touch `public`. Verified on 2026-07-26 with a full round trip: the scratch database
came back with the same 6 decisions and 16 events, and an identical md5 over the decision
rows.

Do not shortcut this with `pg_dump --data-only`: `decision` and `decision_event` carry
non-deferrable self-references (`merged_into_id`, `retracts_event_id`), and the
`--disable-triggers` workaround needs a superuser, which the local `postgres` role is not.

Once a cloud project exists this becomes its provider's job. Until then the dump above is
the only copy in existence.

## 5. A second machine

Bringing the project up from a clone:

```bash
git clone git@github.com:adonay1991/dex.git
cd dex
bun install
bun run db:start          # local Supabase in Docker + migrations
bun run dev:env           # writes apps/web/.env.local from `supabase status`
bun run db:seed           # dev user + "atlax" workspace + the 3 casara cases
bun run --filter '@dex/web' dev    # http://localhost:3100
bun run ci:local          # the full gate, once
```

Requirements: **Bun** (never npm or yarn), **Docker**, and the **Supabase CLI** (verified
with 2.109–2.110). `scripts/dev-seed.sh` also uses `python3` and `curl`. The container name
(`supabase_db_dex`) is derived by the CLI from the `project_id` in `supabase/config.toml`,
so every `docker exec` in the scripts and in this guide works unchanged on any machine —
including a CI runner.

**The decisions do not travel in the repository.** It carries the schema and the scripts;
the rows live in each machine's local Postgres, and a fresh clone starts empty. Two scripts
rebuild what is reproducible:

```bash
bun run db:seed                          # DEC-1..DEC-6, the 3 casara cases
bun scripts/backfill-casara-july.ts      # DEC-7..DEC-25, the 19 July decisions
```

Anything captured by hand on the other machine is **not** among them — for that you need a
dump (§4).

Two rules while there is no cloud project:

- **One writer per checkout.** If both machines will touch the repo at once, separate
  branches; never switch branch in a checkout someone else is using.
- **The databases do not sync.** They are two independent local Postgres instances, so each
  machine has its own history and they only agree on what the seed scripts generate. The
  cloud project in §3 is the way out.
