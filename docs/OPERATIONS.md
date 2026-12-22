# Operations, monitoring and incident response

## Health endpoints

The bot exposes two dependency-free HTTP endpoints on `HEALTH_HOST`/`HEALTH_PORT` (defaults `0.0.0.0:8080`):

- `GET /livez`: event loop and HTTP listener are responsive. Use for container liveness.
- `GET /readyz`: returns 200 only after Telegram commands and the notification worker scheduler initialize; returns 503 during startup/shutdown.

Neither endpoint returns configuration, credentials, Telegram IDs, database details or personal data. They are process checks, not proof Supabase or Telegram are reachable. Use synthetic canary checks from a trusted monitor for external dependencies.

## Signals and alert thresholds

Collect platform/container metrics and sanitized logs without request bodies, Telegram initData, invite tokens, diary/mood content, question answers, bot tokens or Supabase keys.

Recommended alerts:
- Container restart or `/livez` failure: alert after 2 consecutive failures.
- `/readyz` unavailable for more than 2 minutes after deploy: stop rollout.
- `notification_dead_letters_present`: alert on any increase.
- Notification queue age above 15 minutes during an enabled delivery window: investigate.
- Supabase Auth/Edge Function errors or Telegram 429 rates above baseline: pause rollout.

Do not log raw outbox payloads or user identifiers in alerts. Keep events to aggregate counts and non-sensitive error classes.

## Incident response

1. **Contain:** pause the bot worker by stopping the bot process or disabling its worker schedule. Do not delete outbox rows to hide symptoms.
2. **Preserve:** capture deployment revision, timestamps, aggregate queue counts and sanitized error classes.
3. **Assess privacy:** determine whether a notification reached an inactive/former member or included unintended content. If so, stop delivery and follow the privacy incident process.
4. **Recover:** fix on a feature branch, run CI and staging acceptance, then deploy a reviewed revision.
5. **Reconcile:** inspect pending/failed/dead counts, verify former members cannot receive new content, and record follow-up work.

## Rollback

- Keep the previous bot image/revision available.
- Roll back the bot application independently from the database migration only when backward-compatible.
- Do not automatically reverse additive migrations. Prefer a forward fix; destructive rollback requires a reviewed backup and explicit approval.
- If a migration is not backward-compatible, stop before applying it and document a coordinated application/database rollback.
- After rollback, verify health endpoints, Telegram polling, outbox queue age and synthetic account flows.

## Backup and restore rehearsal

Use provider-managed encrypted backups/PITR where available. Record provider, schedule, retention, region, encryption, recovery-point objective (RPO) and recovery-time objective (RTO).

For rehearsal, obtain a provider-generated custom-format PostgreSQL backup and restore it only to a new blank disposable database:

```bash
RESTORE_DATABASE_URL='postgresql://…/empty_restore_db' \
RESTORE_CONFIRM='I_UNDERSTAND_THIS_IS_DISPOSABLE' \
BACKUP_FILE='./staging-backup.dump' \
bash scripts/restore_rehearsal.sh
```

The script never creates or drops a database. Verify row counts, Auth identities, Storage objects/policies, RLS behavior, Edge Function secrets and a two-user login after restore. A successful `pg_restore` alone is not full application recovery.

## Performance inspection

Run only against disposable/staging data, never production:

```bash
STAGING_DATABASE_URL='postgresql://…/staging' \
PERFORMANCE_CONFIRM='I_UNDERSTAND_THIS_IS_NOT_PRODUCTION' \
bash scripts/performance_smoke.sh
```

This reports table scan counters, row estimates, relevant indexes and outbox volume. It is an inspection aid, not a load test or SLO measurement. Populate staging with representative synthetic data before comparing plans.

## Release and pilot policy

1. Run static preflight and CI.
2. Apply migrations to disposable Supabase/PostgreSQL and run all RLS/domain tests.
3. Complete browser E2E and two-user Telegram acceptance using disposable accounts.
4. Complete restore rehearsal, dependency/security review and performance checks.
5. Deploy to staging and observe at least one full daily-question/notification cycle.
6. Start a small explicit opt-in pilot only after all blockers are signed off.
7. Triage issues daily; pause enrollment on privacy/security incidents or repeated delivery failures.
