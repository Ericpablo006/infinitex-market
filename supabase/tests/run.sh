#!/usr/bin/env bash
# Sobe um PostgreSQL temporário, aplica shim + migrations + seed e roda os testes SQL.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
DATA="$(mktemp -d)"; PORT="${PGPORT_TEST:-54329}"
chmod 755 "$DATA"; chown postgres "$DATA" 2>/dev/null || true
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
cleanup() { as_pg "$PGBIN/pg_ctl" -D "$DATA" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
as_pg "$PGBIN/initdb" -D "$DATA" -A trust -U postgres >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp -c listen_addresses=''" -w start >/dev/null
export PGHOST=/tmp PGPORT=$PORT PGUSER=postgres
psql -qAt -v ON_ERROR_STOP=1 -c "create database t" postgres
export PGDATABASE=t
psql -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/00_shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "-> $(basename "$f")"; psql -q -v ON_ERROR_STOP=1 -f "$f"; done
for f in "$ROOT"/supabase/tests/[1-9]*.sql; do echo "== $(basename "$f")"; psql -q -v ON_ERROR_STOP=1 -f "$f"; done
echo "TODOS OS TESTES DE BANCO PASSARAM"
