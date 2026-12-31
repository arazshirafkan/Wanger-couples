# Wanger Couples

A bilingual Persian/English couples web app built on Supabase. Email/password authentication and web invitations are the primary experience; Telegram remains an optional future adapter.

> **Security and release status:** this repository is currently public and is not production-ready. Do not store real relationship data or deploy for real users until the release blockers in [Security](docs/SECURITY.md) and [Roadmap](docs/ROADMAP.md) are resolved.

## Product domains

- Primary Wanger domain: `https://wanger.uk`
- Wanger Couples Web App: `https://couples.wanger.uk` (product subdomain)

## Repository layout

- `bot/`: Telegram bot adapter, notification worker and Docker runtime.
- `web/`: standalone responsive web application; no Telegram SDK is required.
- `supabase/migrations/`: ordered database migrations.
- `supabase/functions/tg-auth/`: Telegram WebApp initData verification Edge Function.
- `supabase/functions/delete-account/`: JWT-protected account deletion Edge Function.
- `.github/workflows/retention.yml`: bounded operational-data cleanup (requires repository secrets and merge to the default branch).
- `.github/workflows/daily-questions.yml`: every-15-minute enqueue of due couple-local daily questions (requires repository secrets and merge to the default branch).
- `tests/`: SQL fixtures, RLS/domain tests and frontend adapter tests.
- `supabase/legacy/`: original schema retained for reference only; do not apply it.
- `docs/`: architecture, security, privacy, deployment, operations and roadmap.

## Implemented product capabilities

The current feature branches contain the following implementation work. These branches and PRs have not all been merged or deployed.

- **Identity baseline:** Supabase Auth identity, RLS-backed profiles and optional Telegram identity adapter.
- **Phase 1:** authenticated persistence for profile, mood, diary, events, cycle data and relationship date.
- **Phase 2:** consent history, invitation revocation, leave-couple lifecycle, data export/deletion, private profile photos and operational retention.
- **Phase 3:** Home, Mood, Diary, Events and Profile flows; recurring events; privacy-safe miss-you signals; Persian/English localization; timezone preferences; mobile accessibility.
- **Phase 4:** 30 bilingual daily prompts, couple-local scheduling, private-first answers and deduplicated reminder enqueueing.
- **Phase 5:** optional Telegram Outbox delivery worker, retries/backoff, quiet hours, per-user preferences and dead-letter handling. The web-first release does not require this worker.
- **Phase 6:** bot health endpoints, release preflight, guarded restore/performance scripts and operations runbook.

## Verification boundary

CI covers syntax, frontend adapter tests, PostgreSQL migrations and RLS/domain tests, Telegram HMAC vectors, Edge Function checks, health tests, preflight, shell validation and Docker build. CI does **not** prove live Telegram/Supabase authentication, real two-user behavior, browser/device usability, provider backup recovery, production alerting or load capacity.

See [Roadmap](docs/ROADMAP.md) for phase status and outstanding acceptance gates. See [Operations](docs/OPERATIONS.md) before any staging exercise.

## Security rules

- Do not apply migrations to production until they have been reviewed and tested on disposable infrastructure.
- Keep production data out of development and CI.
- Never put a Supabase service-role key or Telegram bot token in frontend code or commit real secrets.
- Keep service-role credentials in trusted server-side secret stores only.
- Consent must be explicit, revocable and checked at read time.
- Do not enable real users until email authentication, invitation lifecycle and two-user privacy flows pass end-to-end tests.

## Web-first authentication and invitations

- Sign-up, email verification, password sign-in, password recovery, session restore and sign-out are handled by Supabase Auth.
- A database trigger creates a profile for each new Auth user; `profiles.tg_id` is nullable.
- Invitation links contain a random one-time token. The browser hashes it with SHA-256 before sending it to an authenticated RPC; only the hash is stored.
- The authenticated RPCs create a couple for the inviter if needed, enforce the two-member limit under a row lock, and reject self-joins, expired links and users already in another couple.
- Telegram is not required for sign-up, pairing, daily questions or core web features. The bot and Telegram-specific delivery remain optional adapters.

## Optional Telegram bot environment

The web-first release does not require a bot host. If the optional Telegram adapter is deployed, its server-side values are (see `bot/.env.example`):

- `BOT_TOKEN`
- `APP_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`

`BOT_USERNAME` is optional. Edge Functions use their separately documented variables in [Deployment](docs/DEPLOYMENT.md). Never expose service-role credentials to the browser.

## Local checks and container

From the repository root:

```bash
python -m compileall -q bot scripts
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
bash -n scripts/restore_rehearsal.sh scripts/performance_smoke.sh
```

These checks validate syntax and packaging only. They do not prove Telegram delivery, database permissions, invitation races or provider-level integration.

## Branch and release workflow

Use feature branches, review the complete diff, run CI and test against disposable infrastructure. Merge only after all acceptance criteria pass. Protect `main` with required CI checks and disallow force-push/deletion. The repository is currently public; changing visibility and enabling branch protection are owner-level release tasks.
