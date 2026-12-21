# Wanger Couples

A couples companion app built around a Telegram Bot, Telegram Mini App, and Supabase.

> **Security and release status:** this repository is currently public and the integration work is not production-ready. Do not store real relationship data or deploy for real users until the release blockers in [Security](docs/SECURITY.md) are resolved. The product description is not a repository visibility setting.

## Repository layout

- `bot/`: Telegram bot adapter and Docker runtime.
- `web/`: Telegram Mini App frontend.
- `supabase/migrations/`: database migrations (review and test before applying).
- `supabase/functions/tg-auth/`: Telegram WebApp initData verification Edge Function.
- `supabase/functions/delete-account/`: JWT-protected account deletion Edge Function.
- `.github/workflows/retention.yml`: daily bounded cleanup of operational metadata after the workflow is merged and its Supabase repository secrets are configured.
- `.github/workflows/daily-questions.yml`: every-15-minute enqueue of due couple-local daily questions after merge and secret configuration.
- `supabase/config.toml`: Supabase CLI configuration.
- `tests/`: SQL test fixtures and RLS/domain test scripts.
- `supabase/legacy/`: original schema retained for reference only. Do not apply it to a new or existing database.
- `docs/`: architecture, security, privacy, deployment and roadmap documentation.

## Current implementation status

- Telegram bot commands for opening the Mini App and creating/accepting couple invitations are implemented.
- Telegram WebApp authentication verification, replay protection and database-backed rate limiting are implemented in the integration branch.
- Core database tables, RLS policies, consent-aware views, couple/invitation RPCs and notification outbox foundations are present.
- Phase 1 Mini App persistence is implemented on the `phase-1-persistence` branch: profile, mood, diary, events, cycle and relationship-date data use the authenticated Supabase session and RLS. It is not yet merged or deployed.
- Phase 2 privacy and relationship lifecycle controls are implemented on the `phase-2-privacy-lifecycle` branch: consent history, invitation revocation, leave-couple, data export, account deletion, private profile photos and operational retention. It is not yet merged or deployed.
- Phase 4 daily questions are implemented on `phase-4-daily-questions`: a bilingual categorized question bank, couple-timezone daily selection, one answer per partner/day, private-first answer reveal, configurable local schedule and deduplicated outbox enqueueing. It is not yet merged or deployed.
- Phase 4 queues daily-question reminders; actual Telegram delivery workers and notification preferences remain Phase 5 work. Production operations are not complete.
- Automated CI covers Python/inline-JavaScript syntax, PostgreSQL migrations and RLS/domain SQL tests, plus Deno type-check/HMAC test vectors. It does not yet cover real Telegram/Supabase/browser E2E behavior.

Read [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Privacy](docs/PRIVACY.md), [Deployment](docs/DEPLOYMENT.md) and [Roadmap](docs/ROADMAP.md) before changing or deploying the system.

## Important safety rules

- Do not run migrations against production until reviewed and tested on disposable infrastructure.
- Keep production data out of development and CI.
- Never put a Supabase service-role key or Telegram bot token in frontend code or commit real secrets.
- Keep service-role credentials in trusted server-side secret stores only.
- Consent must be explicit, revocable and checked at read time.
- Do not deploy the bot or Mini App for real users until Telegram/Supabase authentication and the two-user flows pass end-to-end tests.

## Telegram bot

The bot is a thin trusted adapter. It does not read or write legacy tables such as `members`, `docs`, `questions_sent`, or the legacy `answers` structure.

- `/start` opens the Mini App. The Telegram identity is verified by the `tg-auth` Edge Function when the Mini App opens.
- `/invite` requires the user to have opened the Mini App at least once. It creates a couple if needed and issues a random, one-use invitation. Only a SHA-256 hash of the invitation token is stored in PostgreSQL.
- `/start <invite-token>` accepts an invitation after the recipient has authenticated in the Mini App. The database RPC validates expiry, revocation, single use and membership limits.
- The bot adapter currently handles authentication entry and invitation flows. Diary, mood, events and cycle persistence are being integrated in the Mini App through the new schema and consent rules; daily questions and reminders remain later phases.

## Bot environment

Copy `bot/.env.example` to a local `.env` file for development. Do not commit the resulting file.

Required server-only values:

- `BOT_TOKEN`
- `APP_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`

`BOT_USERNAME` is optional. The Edge Function has a separate set of required secrets; see [Deployment](docs/DEPLOYMENT.md). Do not assume the bot and Edge Function variable names are interchangeable.

## Local checks and container

From the repository root:

```bash
python -m compileall -q bot
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
```

The container runs as a non-root user. These commands check packaging and syntax only. They do not prove Telegram behavior, database permissions, invitation races or notification delivery.

## Branch workflow

Make changes on feature branches, review the diff, run automated tests against disposable infrastructure, and merge into `main` only after all acceptance criteria pass. Protect `main` with required CI checks and disallow force-push/deletion. Never apply unreviewed migrations to production.

## Notifications (Phase 5)

Daily-question reminders are queued by the Phase 4 scheduler and delivered by the trusted bot outbox worker. Per-user quiet hours and notification opt-in are configurable in the Mini App. Apply the Phase 5 migration after Phase 4 and deploy the bot with both `bot.py` and `notifications.py`. See [Deployment](docs/DEPLOYMENT.md) for staging checks and operational limits.

## Release readiness (Phase 6)

The bot provides `/livez` and `/readyz` health checks; CI runs static release preflight and health tests. Backup/restore and performance inspection scripts are guarded for disposable/staging environments. See [Operations](docs/OPERATIONS.md) for alerting, incident response, rollback and the opt-in pilot gate. Real browser/two-user acceptance and provider-level backup/security checks remain deferred to the final integrated test pass.
