# Deployment and Environment Guide

## Current deployment status

The repository contains a bot Dockerfile/Procfile, a Supabase CLI config, an Edge Function and database migrations. Their presence does not prove that any live environment is configured or healthy. No production deployment is approved by this document.

## Required environments

Maintain at least:

1. **CI**: disposable PostgreSQL instance; no production secrets or user data.
2. **Development/staging**: a dedicated Supabase project, separate from the legacy `wanger_couples` project.
3. **Production**: an isolated Supabase project. A Telegram bot host is optional and is not part of the web-first release.

## Optional Telegram bot runtime variables

From `bot/.env.example`:

- `BOT_TOKEN` (required)
- `APP_URL` (required)
- `SUPABASE_URL` (required)
- `SUPABASE_SERVICE_KEY` (required, server-side only)
- `BOT_USERNAME` (optional)
- `LOG_LEVEL` (optional)

## Edge Function variables

### Required for the web-first release

The account deletion function `supabase/functions/delete-account/index.ts` uses:

- `ALLOWED_ORIGIN`: exact deployed web origin.
- `PROJECT_URL` (or `SUPABASE_URL`).
- `SERVICE_ROLE_KEY`: server-side only.

### Optional Telegram adapter

The `tg-auth` function uses `BOT_TOKEN`, `ALLOWED_ORIGIN`, `PROJECT_URL` and `SERVICE_ROLE_KEY`. The standalone web client never calls it. Deploy it only if the Telegram adapter is intentionally re-enabled.

Set Edge Function secrets in the Supabase secret store. Never put service-role values in frontend build variables.

## Frontend build configuration

The standalone web app does not contain a hard-coded Supabase project URL or key. Cloudflare Pages generates `web/config.js` at build time:

```bash
node scripts/build_web_config.mjs
```

Configure these **public browser build variables**:

- `SUPABASE_URL`: HTTPS URL of the dedicated staging or production Supabase project.
- `SUPABASE_PUBLISHABLE_KEY`: modern `sb_publishable_` key (legacy `anon` is accepted only for compatibility).

Use repository root as the Pages root directory, build command `node scripts/build_web_config.mjs`, and output directory `web`. Preview builds may set `ALLOW_UNCONFIGURED_BUILD=true` only to display the non-interactive setup notice; never set it for production. Production must have valid `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` values. The generated `web/config.js` is git-ignored. The build script rejects service-role and Supabase secret keys. Never configure `SUPABASE_SERVICE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` or `SERVICE_ROLE_KEY` as frontend variables.

Use separate project values for Preview/Staging and Production. The web app uses Supabase Auth email/password with PKCE. Set the Auth **Site URL** and **Redirect URLs** to the exact staging and production HTTPS origins. Keep email confirmation enabled for public sign-up. The reset-password redirect must also be allowlisted.

## Wanger domain hierarchy

- Primary Wanger domain: `https://wanger.uk`
- Wanger Couples web app: `https://couples.wanger.uk`

Attach `couples.wanger.uk` to the Cloudflare Pages project only after the correct project and staging validation exist. Configure the `delete-account` Edge Function `ALLOWED_ORIGIN` to the exact production origin `https://couples.wanger.uk` (no trailing slash or path). The custom domain is a release target, not evidence that DNS, Pages or TLS are already configured.

Telegram `APP_URL`, Telegram Mini App URLs and the `tg-auth` origin are optional legacy-adapter settings and are not required for the web-first release.

## Database setup

- Review migrations in timestamp order.
- Apply them first to a disposable PostgreSQL/Supabase environment.
- Run the repository CI database tests.
- Inspect the resulting grants, RLS policies, functions and Auth hook configuration.
- Back up production before any production migration.
- Apply production migrations only through a documented, reviewed release operation.

## Web app persistence and authentication

The browser loads `web/data.js` alongside `web/index.html`. Deploy both files from the same revision and keep their relative paths intact. The browser uses only the Supabase publishable key and the signed-in user's session; never add a service-role key to either web file.

The Phase 1 migration is `supabase/migrations/20261221000000_phase1_app_persistence.sql`. It adds the couple relationship start date and authenticated RPCs for safe couple context and date updates. Apply it only after the earlier core and session-lifetime migrations in timestamp order, first in a disposable project.

The web app requires these database objects to exist before the frontend is deployed:
- `get_couple_context()`
- `set_relationship_start_date(uuid,date)`
- `partner_cycle_view(uuid)`
- `set_consent(uuid,text,boolean)`

The generated `web/config.js` must identify the same Supabase project where the complete migration chain and Supabase Auth configuration are deployed. The standalone web flow does not require the `tg-auth` Edge Function. The publishable key is public by design; the service-role key is not. Never point the frontend at a project whose schema has not passed the integrated migration and RLS tests.

## Bot checks

From the repository root:

```bash
python -m compileall -q bot
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
```

These are packaging/syntax checks, not proof of Telegram delivery or database integration.

## Integrated acceptance test plan

Use [docs/TEST_PLAN.md](TEST_PLAN.md) as the authoritative disposable-environment test matrix for authentication, two-user privacy, lifecycle, core couple features, daily questions, Telegram notifications, account deletion, restore, monitoring and release exit criteria. Record evidence for every test; synthetic CI tests do not count as real-environment acceptance.

## Release checklist

- [ ] Supabase Auth Site URL and Redirect URLs include `https://couples.wanger.uk` exactly; staging origin is also allowlisted.
- [ ] Email sign-up, confirmation, sign-in, password recovery and session restoration pass in a real browser.
- [ ] Two-user web invitation acceptance, expiry, replay rejection and RLS privacy tests pass.
- [ ] The web-first release works with no Telegram bot, Telegram SDK or Telegram login.

- [ ] Correct environment variables configured in trusted secret stores.
- [ ] Production Pages custom domain `couples.wanger.uk` is attached and TLS is valid.
- [ ] Frontend build variables point to the verified production Supabase project; no service-role key is present in frontend configuration.
- [ ] Supabase Auth Site URL and Redirect URLs include `https://couples.wanger.uk` exactly.
- [ ] The web-first release works with no Telegram bot, Telegram SDK, or Telegram login.
- [ ] Supabase Auth custom access-token hook enabled and tested.
- [ ] Migrations applied and RLS tests pass in staging.
- [ ] Email sign-up, verification, sign-in, password recovery and session restoration pass in a real browser.
- [ ] Two-user invitation acceptance, expiry, replay rejection and RLS privacy tests pass.
- [ ] Telegram authentication E2E is optional and deferred; it is not a web release gate.
- [ ] Two-user invitation and couple flow passes.
- [ ] Backup and restore rehearsal completed.
- [ ] Phase 2 migration applied in disposable Supabase and Storage bucket policies verified.
- [ ] `delete-account` deployed with JWT verification and correct `ALLOWED_ORIGIN`, `PROJECT_URL`, `SERVICE_ROLE_KEY`.
- [ ] Consent, invitation revocation, leave, photo access and account deletion tested with two disposable users.
- [ ] `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` GitHub Actions secrets configured and the daily retention workflow verified.
- [ ] Provider-managed backup and platform-log retention windows recorded and reviewed.
- [ ] Phase 4 daily-question migration applied in disposable Supabase and tested with two accounts.
- [ ] `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` configured for `.github/workflows/daily-questions.yml`; manual scheduler run verified.
- [ ] Logs and alerts checked for secret/PII leakage.
- [ ] Rollback plan documented.
- [ ] Production approval recorded.

## Phase 2 privacy and lifecycle

Apply `supabase/migrations/20261221010000_phase2_privacy_lifecycle.sql` after the Phase 1 migration. It adds consent audit history, safe relationship/invitation lifecycle RPCs, expanded data export, profile-photo Storage policies and operational retention.

Deploy the `delete-account` Edge Function with JWT verification enabled (the repository's `supabase/config.toml` sets `verify_jwt = true`). The Mini App sends the current user's access token; the function verifies it and uses the service-role key only server-side.

The migration creates a private `profile-photos` bucket with a 5 MB limit and JPEG/PNG/WebP MIME allowlist. The browser uses authenticated Storage downloads so partner access is checked by RLS; do not replace these with long-lived signed URLs.

The repository includes `.github/workflows/retention.yml`, scheduled daily at 03:17 UTC. After this workflow is merged to the default branch, configure GitHub Actions repository secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; the workflow invokes `purge_expired_operational_data()` using the service-role key and prints only row-count metadata. It can also be run manually with `workflow_dispatch`. The function is not executable by `anon` or `authenticated`. Configure actual provider backup and platform-log retention separately; account deletion cannot immediately erase copies already present in provider-managed backups.


## Phase 4 daily questions

Apply `supabase/migrations/20261222000000_phase4_daily_questions.sql` after the Phase 2 migration. It seeds the bilingual question bank, adds couple-local timezone/reminder preferences, exposes authenticated question/answer RPCs and adds a service-role-only outbox scheduler.

The `daily-questions.yml` workflow runs every 15 minutes from `main` and can be dispatched manually. It requires the same GitHub Actions repository secrets as the retention workflow: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. It only queues deduplicated `daily_question` outbox rows; it does not deliver Telegram messages. The Phase 5 worker is responsible for delivery, retries and quiet hours.

New couples inherit the creator's profile timezone if it is a valid IANA timezone; otherwise UTC is used. Either active member can update the shared couple timezone, local reminder time and enabled flag from the Questions tab. Choose a timezone both partners understand because it defines the shared daily boundary.

## Phase 5 notification delivery

The existing trusted bot worker also runs the outbox dispatcher. Deploy the same revision of `bot/bot.py` and `bot/notifications.py`; the Docker image copies both modules. No additional GitHub secret is introduced. The bot host requires the existing `BOT_TOKEN`, `APP_URL`, `SUPABASE_URL` and server-only `SUPABASE_SERVICE_KEY`.

Apply `supabase/migrations/20261222010000_phase5_notification_delivery.sql` after Phase 4. It adds user-owned notification preferences, lease tokens, cancellation state, bounded retries and quiet-hour deferrals. The Mini App exposes the user's notification timezone, quiet-hours interval and daily-question notification toggle in the question settings sheet.

Run `python -m unittest discover -s tests -p 'test_*.py'`, the full CI PostgreSQL migration/RLS suite, and a disposable two-user Telegram acceptance test before enabling the worker in production. Verify a successful delivery, already-answered cancellation, disabled notification cancellation, overnight quiet-hour deferral, Telegram 429 retry, permanent blocked-user handling, stale-lease recovery and dead-letter log alerting.

Monitor the bot host logs for `notification_dead_letters_present`. Telegram does not expose a sendMessage idempotency key; a crash between Telegram acceptance and the database acknowledgement can produce a duplicate on lease recovery. Do not describe this integration as exactly-once.

## Phase 6 release readiness

The bot exposes `/livez` and `/readyz` on `HEALTH_HOST`/`HEALTH_PORT` (defaults `0.0.0.0:8080`). Configure platform liveness/readiness probes to call these paths. Restrict access to the platform health-check network where supported; these are process checks, not a public diagnostics API. The Docker image includes a liveness HEALTHCHECK and runs as non-root `appuser`.

Before staging sign-off:

```bash
python scripts/release_preflight.py
python -m unittest discover -s tests -p 'test_*.py'
python -m compileall -q bot scripts
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
```

Use `python scripts/release_preflight.py --check-env` only inside a trusted bot runtime/protected deployment job; it validates required variables without printing values. For backup restore and performance inspection, follow [Operations](OPERATIONS.md). Both scripts require explicit non-production confirmation and never drop/create databases.
