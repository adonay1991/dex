#!/usr/bin/env bash
# Local dev seed: creates the dev user, the "atlax" workspace and runs the casara
# backfill. Idempotent. Run after `supabase db reset`.
#   bun run db:seed
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f apps/web/.env.local ]; then
  bash scripts/dev-env.sh
fi
set -a
# shellcheck disable=SC1091
source apps/web/.env.local
set +a

EMAIL="adonay@dex.local"
PASSWORD="dex-local-dev-1"

# create (or fetch) the dev user via the auth admin API
create_resp="$(curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true}")"

uid="$(echo "$create_resp" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("id",""))')"
if [ -z "$uid" ]; then
  uid="$(docker exec supabase_db_dex psql -U postgres -d postgres -t -A \
    -c "select id from auth.users where email = '$EMAIL' limit 1")"
fi
if [ -z "$uid" ]; then
  echo "could not create or find the dev user" >&2
  exit 1
fi

docker exec -i supabase_db_dex psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<SQL
insert into public.workspace (id, slug, name, created_by)
values ('11111111-1111-4111-a111-111111111111', 'atlax', 'Atlax', '$uid')
on conflict (slug) do nothing;
insert into public.workspace_member (workspace_id, user_id, role)
values ('11111111-1111-4111-a111-111111111111', '$uid', 'owner')
on conflict do nothing;
SQL

SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" bun scripts/backfill-casara.ts atlax

echo ""
echo "dev login → $EMAIL / $PASSWORD · http://localhost:3100"
