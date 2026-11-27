#!/usr/bin/env bash
# Applies all migrations to a fresh database per test file and runs it.
# Tests deliberately trigger rejected writes, so psql output is shown only
# when a file fails (a failed assertion stops psql with a non-zero exit).
# Usage: npm run test:db   (needs a local Postgres; PGHOST/PGUSER env as usual)
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)
LOG="$(mktemp)"
DB=""
trap 'rm -f "$LOG"; [ -n "$DB" ] && dropdb --if-exists "$DB" 2>/dev/null; true' EXIT
for t in tests/*_test.sql; do
  DB="aomi_test_$$_$(basename "$t" .sql)"
  createdb "$DB"
  "${PSQL[@]}" -d "$DB" -f tests/auth_stub.sql
  for f in migrations/*.sql; do "${PSQL[@]}" -d "$DB" -f "$f"; done
  if ! "${PSQL[@]}" -d "$DB" -o /dev/null -f "$t" >"$LOG" 2>&1; then
    echo "FAIL $t"; tail -n 25 "$LOG"; exit 1
  fi
  dropdb "$DB"; DB=""
  echo "ok   $t"
done
echo "DB tests passed"
