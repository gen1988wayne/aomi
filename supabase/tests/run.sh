#!/usr/bin/env bash
# Applies all migrations to a fresh database and runs the RLS tests.
# Usage: npm run test:db   (needs a local Postgres; PGUSER/PGHOST env as usual)
set -euo pipefail
cd "$(dirname "$0")/.."
DB="aomi_test_$$"
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
"${PSQL[@]}" -d "$DB" -f tests/auth_stub.sql
for f in migrations/*.sql; do "${PSQL[@]}" -d "$DB" -f "$f"; done
# Expected rejections are printed by psql; hide them so real failures stand out.
"${PSQL[@]}" -d "$DB" -o /dev/null -f tests/rls_test.sql 2>&1 \
  | { grep -vE "violates row-level security|Outlet does not belong|^CONTEXT" || true; }
echo "DB tests passed"
