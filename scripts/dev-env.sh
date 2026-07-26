#!/usr/bin/env bash
# Generate apps/web/.env.local from the running local Supabase stack.
# Usage: bun run dev:env   (stack must be up: bun run db:start)
set -euo pipefail

cd "$(dirname "$0")/.."

status="$(supabase status -o env 2>/dev/null)" || {
  echo "supabase stack is not running — start it with: bun run db:start" >&2
  exit 1
}

get() { echo "$status" | grep "^$1=" | head -1 | cut -d'"' -f2; }

anon="$(get ANON_KEY)"
service="$(get SERVICE_ROLE_KEY)"
jwt="$(get JWT_SECRET)"
api="$(get API_URL)"

if [ -z "$anon" ] || [ -z "$service" ] || [ -z "$jwt" ]; then
  echo "could not read keys from supabase status" >&2
  exit 1
fi

target="apps/web/.env.local"
{
  echo "NEXT_PUBLIC_SUPABASE_URL=$api"
  echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$anon"
  echo "SUPABASE_SERVICE_ROLE_KEY=$service"
  echo "SUPABASE_JWT_SECRET=$jwt"
  echo "NEXT_PUBLIC_APP_URL=http://localhost:3100"
} > "$target"

echo "wrote $target (local supabase keys)"
