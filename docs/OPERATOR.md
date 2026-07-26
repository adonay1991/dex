# Operator guide — what only you can do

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

Full gate: `bun run ci:local` (lint + typecheck + tests) and, for the database,
`supabase db reset` followed by the SQL suites in `supabase/tests/`.

## 2. CLI against your local stack

Create a token in the app (Settings → Tokens), then:

```bash
bun link --cwd packages/cli          # or run it as: bun packages/cli/src/index.ts
dex login --token dexp_… --api-url http://localhost:3100
dex use atlax/casara
dex "Restore same-campaign idempotency" -t architecture -w "premise disproved" --link PR#470
```

For agent sessions use an **agent token** (`dexw_…`, capture scope, short TTL) — never
your personal PAT. Captures from agent tokens are forced to `draft` and land in
`/{workspace}/triage` for a human gesture.

## 3. Things that need you (nothing here is done automatically)

| What | Why it needs you | How to enable |
|---|---|---|
| **GitHub repo** | The repo has no remote; commits are local only. | `gh repo create dex --private --source . --push` (personal account: `adonay1991`). |
| **Supabase cloud project** | Production database + backups (Pro plan ≈ $25/mo — free tier has no backups and pauses). | Create the project, then `supabase link --project-ref <ref>` and `supabase db push`. Set the env vars in Vercel. |
| **Vercel deploy** | Hosting + the weekly cron (`vercel.json` already declares it). | `vercel link` and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`. |
| **OAuth Google / Microsoft** | Requires client id/secret from each provider console; the team lives in Teams so Microsoft (`azure`, tenant `common`) is the one that matters. | Enable the providers in the Supabase dashboard; the login page already routes through `/auth/callback`. Email+password works meanwhile. |
| **Teams weekly digest** | Needs an incoming-webhook URL from your Teams channel. | Set `TEAMS_WEBHOOK_URL` (+ `CRON_SECRET`). Without it, `GET /api/cron/digest` still returns the markdown so you can paste it manually. |
| **In-app AI extraction** | Needs an Anthropic API key (~0.01–0.15 $ per extraction; < 0.50 €/month at occasional use). | Set `ANTHROPIC_API_KEY`. Until then, use the `dex-extract` skill (`.claude/skills/dex-extract/`), which does the same extraction through your Claude subscription and records drafts via the CLI. |
| **JWT secret check** | The CLI API bridges PAT → Supabase JWT with the legacy HS256 secret. | On a fresh cloud project confirm `SUPABASE_JWT_SECRET` exists (Settings → API). If Supabase ever drops it, the fallback is documented in `docs/design/DESIGN.md` §7. |
| **Teams message extension** | Publishing an app package requires tenant admin. | Out of scope for now: the same result is available by pasting into the app (F2 inbox) or running `dex-extract`. |

## 4. Backups — do this before the log matters

Decisions are long-term memory; the export path is deliberately independent of Supabase:

```bash
dex export --format markdown -o decisions.md   # one ADR-style doc per decision
dex export --format jsonl -o decisions.jsonl   # full fidelity (events, evidence, relations)
```

Schedule a weekly `pg_dump` of the production database to your own storage once the cloud
project exists. Both formats are readable without the app.
