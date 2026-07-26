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

# Only these five keys belong to this script. Anything else the operator added by hand
# (CRON_SECRET, TEAMS_WEBHOOK_URL, …) is carried over: restarting the stack must not
# silently delete configuration whose absence fails quietly at runtime.
managed='^[[:space:]]*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_JWT_SECRET|NEXT_PUBLIC_APP_URL)[[:space:]]*='

kept=""
if [ -f "$target" ]; then
  kept="$(grep -vE "$managed" "$target" || true)"
fi

# Write beside the target so a failure leaves the existing file untouched.
tmp="$(mktemp "$target.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
{
  echo "NEXT_PUBLIC_SUPABASE_URL=$api"
  echo "NEXT_PUBLIC_SUPABASE_ANON_KEY=$anon"
  echo "SUPABASE_SERVICE_ROLE_KEY=$service"
  echo "SUPABASE_JWT_SECRET=$jwt"
  echo "NEXT_PUBLIC_APP_URL=http://localhost:3100"
} > "$tmp"
if [ -n "$kept" ]; then
  printf '%s\n' "$kept" >> "$tmp"
fi
chmod 600 "$tmp"
mv "$tmp" "$target"
trap - EXIT

n="$(printf '%s\n' "$kept" | grep -cE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=' || true)"
echo "wrote $target (5 supabase keys refreshed, $n other key(s) preserved)"
