#!/usr/bin/env bash
# Regenerate database/schema.sql from the live TiDB tables (run after npm run db:migrate).
set -euo pipefail
cd "$(dirname "$0")/.."
g() { grep "^$1=" .env | cut -d'=' -f2-; }
M=(mysql -h "$(g DB_HOST)" -P "$(g DB_PORT)" -u "$(g DB_USER)" -p"$(g DB_PASSWORD)" "$(g DB_NAME)" --ssl-mode=REQUIRED --protocol=TCP -N)
{
  echo "-- Silvia Mercado · database schema (source of truth while coding)."
  echo "-- Never edit for schema changes: add database/migrations/YYYYMMDD_HHMMSS_description.sql, apply it (npm run db:migrate), then run npm run db:schema."
  echo "-- Money in centavos MXN · times in UTC · generated $(date -u +%Y-%m-%d) from TiDB (SHOW CREATE TABLE)."
  echo
  for t in $("${M[@]}" -e "SHOW TABLES" 2>/dev/null); do
    "${M[@]}" -e "SHOW CREATE TABLE \`$t\`" 2>/dev/null | cut -f2- | sed 's/\\n/\n/g' | sed -E 's/ AUTO_INCREMENT=[0-9]+//; s#/\*T!\[[a-z_]+\] ([^*]*)\*/#\1#g'
    echo ";"
    echo
  done
} > database/schema.sql
echo "✅ database/schema.sql regenerated ($(grep -c 'CREATE TABLE' database/schema.sql) tables)"
