# Wanger Couples

A couples companion app built around a Telegram Bot, Telegram Mini App, and Supabase.

> **Security and release status:** this repository is currently public and is not production-ready. Do not store real relationship data or deploy for real users until the release blockers in [Security](docs/SECURITY.md) and [Roadmap](docs/ROADMAP.md) are resolved.

## Implemented product capabilities

Feature branches currently contain:
- **Phase 0:** Telegram Mini App authentication baseline, replay/rate-limit protections, Supabase Auth integration, core schema/RLS and CI.
- **Phase 1:** authenticated persistence for profile, mood, diary, events, cycle data and relationship date.
- **Phase 2:** consent history, invitation revocation, leave-couple lifecycle, data export/deletion, private profile photos and operational retention.
- **Phase 3:** Home, Mood, Diary, Events and Profile flows; recurring events; privacy-safe miss-you signals; Persian/English localization; timezone preferences; mobile accessibility.
- **Phase 4:** 30 bilingual daily prompts, couple-local scheduling, private-first answers and deduplicated reminder enqueueing.

The phases are implemented in review branches and are not all merged or deployed.

## Verification boundary

CI covers syntax, frontend adapter tests, PostgreSQL migrations and RLS/domain tests, Telegram HMAC vectors and Edge Function checks. It does **not** prove live Telegram/Supabase authentication, real two-user behavior, browser/device usability or provider recovery.

See [Roadmap](docs/ROADMAP.md), [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Privacy](docs/PRIVACY.md) and [Deployment](docs/DEPLOYMENT.md).

## Security rules

- Do not apply migrations to production until reviewed and tested on disposable infrastructure.
- Keep production data out of development and CI.
- Never put a Supabase service-role key or Telegram bot token in frontend code or commit real secrets.
- Keep service-role credentials in trusted server-side secret stores only.
- Consent must be explicit, revocable and checked at read time.
- Do not enable real users until Telegram/Supabase authentication and two-user flows pass end-to-end tests.

## Telegram bot

- `/start` opens the Mini App. Telegram identity is verified by the `tg-auth` Edge Function when the Mini App opens.
- `/invite` creates a couple if needed and issues a random, one-use invitation; only a SHA-256 hash is stored.
- `/start <invite-token>` accepts an invitation after authentication. The database validates expiry, revocation, single use and membership limits.
- The Phase 4 scheduler only enqueues reminders; Telegram delivery, retries and quiet hours belong to Phase 5.

## Server-side environment

Required bot values (see `bot/.env.example`): `BOT_TOKEN`, `APP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`. Never expose service-role credentials to the browser. Edge Function variables are documented separately in [Deployment](docs/DEPLOYMENT.md).

## Local checks

```bash
python -m compileall -q bot scripts
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
bash -n scripts/restore_rehearsal.sh scripts/performance_smoke.sh
```

These checks validate syntax and packaging only, not live integration.

## Branch workflow

Use feature branches, review the complete diff, run CI and test against disposable infrastructure. Merge only after acceptance criteria pass. Protect `main` with required CI checks and disallow force-push/deletion. The repository is currently public; changing visibility and enabling branch protection are owner-level release tasks.

## Notifications (Phase 5)

Daily-question reminders are queued by the Phase 4 scheduler and delivered by the trusted bot outbox worker. Per-user quiet hours and notification opt-in are configurable in the Mini App. Apply the Phase 5 migration after Phase 4 and deploy the bot with both `bot.py` and `notifications.py`. See [Deployment](docs/DEPLOYMENT.md) for staging checks and operational limits.