#!/usr/bin/env bash
set -euo pipefail
: "${STAGING_DATABASE_URL:?Set STAGING_DATABASE_URL to a disposable/staging PostgreSQL database}"
: "${PERFORMANCE_CONFIRM:?Set PERFORMANCE_CONFIRM=I_UNDERSTAND_THIS_IS_NOT_PRODUCTION}"
[[ "$PERFORMANCE_CONFIRM" == "I_UNDERSTAND_THIS_IS_NOT_PRODUCTION" ]] || { echo "Refusing non-staging target." >&2; exit 2; }
command -v psql >/dev/null || { echo "psql is required." >&2; exit 2; }
psql "$STAGING_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
\timing on
select schemaname,relname,n_live_tup,n_dead_tup,seq_scan,idx_scan
from pg_stat_user_tables order by n_live_tup desc limit 20;
select tablename,indexname,indexdef from pg_indexes
where schemaname='public' and tablename in
('profiles','couple_members','diary_entries','moods','couple_events','notifications_outbox','question_log','answers')
order by tablename,indexname;
select status,kind,count(*) as queued from public.notifications_outbox
group by status,kind order by status,kind;
SQL
