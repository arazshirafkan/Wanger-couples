# Deployment and Environment Guide

## Current deployment status

The repository contains a bot Dockerfile/Procfile, a Supabase CLI config, an Edge Function and database migrations. Their presence does not prove that any live environment is configured or healthy. No production deployment is approved by this document.

## Required environments

Maintain at least:

1. **CI**: disposable PostgreSQL instance; no production secrets or user data.
2. **Development/staging**: separate Supabase project and Telegram test bot where practical.
3. **Production**: isolated Supabase project and trusted bot host with restricted access.

## Bot runtime variables

From `bot/.env.example`:

- `BOT_TOKEN` (required)
- `APP_URL` (required)
- `SUPABASE_URL` (required)
- `SUPABASE_SERVICE_KEY` (required, server-side only)
- `BOT_USERNAME` (optional)
- `LOG_LEVEL` (optional)

## Edge Function variables

From `supabase/functions/tg-auth/index.ts`:

- `BOT_TOKEN`
- `ALLOWED_ORIGIN`
- `PROJECT_URL`
- `SERVICE_ROLE_KEY`

Set these in the Supabase Edge Function secret store. Confirm the origin is the exact deployed Mini App origin. Do not place service-role values in frontend build variables.

## Database setup

- Review migrations in timestamp order.
- Apply them first to a disposable PostgreSQL/Supabase environment.
- Run the repository CI database tests.
- Inspect the resulting grants, RLS policies, functions and Auth hook configuration.
- Back up production before any production migration.
- Apply production migrations only through a documented, reviewed release operation.

## Phase 1 Mini App persistence

The browser loads `web/data.js` alongside `web/index.html`. Deploy both files from the same revision and keep their relative paths intact. The browser uses only the Supabase publishable key and the signed-in user's session; never add a service-role key to either web file.

The Phase 1 migration is `supabase/migrations/20261221000000_phase1_app_persistence.sql`. It adds the couple relationship start date and authenticated RPCs for safe couple context and date updates. Apply it only after the earlier core and session-lifetime migrations in timestamp order, first in a disposable project.

The Mini App now requires these database objects to exist before the new frontend is deployed:
- `get_couple_context()`
- `set_relationship_start_date(uuid,date)`
- `partner_cycle_view(uuid)`
- `set_consent(uuid,text,boolean)`

The existing `SB_URL` and publishable key in `web/index.html` must identify the same Supabase project where the migrations and `tg-auth` Edge Function are deployed. The key is public by design; the service-role key is not.

## Bot checks

From the repository root:

```bash
python -m compileall -q bot
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
```

These are packaging/syntax checks, not proof of Telegram delivery or database integration.

## Release checklist

- [ ] Correct environment variables configured in trusted secret stores.
- [ ] Mini App origin matches `ALLOWED_ORIGIN`.
- [ ] Supabase Auth custom access-token hook enabled and tested.
- [ ] Migrations applied and RLS tests pass in staging.
- [ ] Telegram authentication E2E passes.
- [ ] Two-user invitation and couple flow passes.
- [ ] Backup and restore rehearsal completed.
- [ ] Logs and alerts checked for secret/PII leakage.
- [ ] Rollback plan documented.
- [ ] Production approval recorded.
