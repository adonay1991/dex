#!/usr/bin/env bash
# Run the SQL suites in supabase/tests/ against the local Supabase database, the way the
# `db` job of .github/workflows/ci.yml does. `psql` is not on the PATH here, so every
# statement goes through the Docker container. Each suite is wrapped in begin/rollback,
# so a run leaves no rows behind and can be repeated.
#   bun run test:db   (stack must be up: bun run db:start)
set -euo pipefail
cd "$(dirname "$0")/.."

container="supabase_db_dex"

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is not installed — the local Supabase stack needs it" >&2
  echo "install Docker Desktop, then: bun run db:start" >&2
  exit 1
fi

if ! docker exec "$container" pg_isready -U postgres -d postgres >/dev/null 2>&1; then
  echo "the local Supabase database is not accepting connections (container: $container)" >&2
  echo "start it with: bun run db:start" >&2
  exit 1
fi

psql() {
  docker exec -i "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"
}

# CI creates the stack from scratch, so it always runs the suites on the newest schema.
# A local stack outlives the migrations directory: an unapplied file means the suites
# below would pass against a stale schema.
applied="$(psql -t -A -c "select version from supabase_migrations.schema_migrations" </dev/null)"
pending=""
for file in supabase/migrations/*.sql; do
  name="$(basename "$file")"
  if ! printf '%s\n' "$applied" | grep -qx "${name%%_*}"; then
    pending="$pending $name"
  fi
done
if [ -n "$pending" ]; then
  echo "these migrations are not applied to the local database:$pending" >&2
  echo "apply them with: supabase migration up" >&2
  exit 1
fi

count=0
for file in supabase/tests/*_test.sql; do
  echo "== $file"
  if ! psql <"$file"; then
    echo "SQL suite failed: $file" >&2
    exit 1
  fi
  count=$((count + 1))
done

echo "$count SQL suites passed"
