# Wanger Couples

Private couples companion app built around a Telegram Bot, Telegram Mini App, and Supabase.

## Repository layout

- `bot/`: Telegram bot adapter and Docker runtime.
- `web/`: Telegram Mini App frontend.
- `supabase/migrations/`: database migrations (review and test before applying).
- `supabase/functions/tg-auth/`: Telegram WebApp initData verification edge function.
- `supabase/config.toml`: Supabase CLI configuration.
- `tests/`: SQL test fixtures and RLS test scripts.
- `supabase/legacy/`: original schema retained for reference only. Do not apply it to a new or existing database.

## Important safety status

**This branch is an in-progress security and architecture revision, not a production-ready release.**

- Do not run any SQL migration against production.
- Use a separate disposable Supabase project for all database experiments.
- The migration and RLS tests still require a real PostgreSQL/Supabase execution pass and security review. A file being present in this repository does not mean it has passed.
- The Telegram authentication function and frontend session exchange must be verified together end-to-end before enabling client database access.
- Never put a Supabase service-role key or Telegram bot token in frontend code or commit real secrets.
- Keep production data out of development and test environments.
- Do not deploy the bot until its environment variables are configured in a trusted server host and the bot/Mini App flow has passed end-to-end tests.

## Telegram bot

The bot is a thin trusted adapter. It does not read or write legacy tables such as `members`, `docs`, `questions_sent`, or the legacy `answers` structure.

- `/start` opens the Mini App. The Telegram identity is verified by the `tg-auth` Edge Function when the Mini App opens.
- `/invite` requires the user to have opened the Mini App at least once. It creates a couple if needed and issues a random, one-use invitation. Only a SHA-256 hash of the invitation token is stored in PostgreSQL.
- `/start <invite-token>` accepts an invitation after the recipient has authenticated in the Mini App. The database RPC validates expiry, revocation, single use, and membership limits.
- Daily questions, diary, mood, cycle, and reminders are deliberately not implemented in this first adapter revision. They must be rebuilt against the new schema and consent rules, not copied from the legacy implementation.

### Bot environment

Copy `bot/.env.example` to a local `.env` file for local development. Do not commit the resulting file.

Required server-only values:

- `BOT_TOKEN`
- `APP_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`

`BOT_USERNAME` is optional; the bot can resolve its username from Telegram. The service-role key must exist only in the trusted bot runtime, never in the browser or a GitHub commit.

### Local checks and container

From the repository root:

```bash
python -m compileall -q bot
docker build -f bot/Dockerfile -t wanger-couples-bot ./bot
```

The container runs as a non-root user. This checks packaging and syntax only. It does not prove Telegram behavior, database permissions, invitation races, or notification delivery.

## Branch workflow

Make changes on a feature branch, review the diff, run automated tests against disposable infrastructure, and merge into `main` only after all acceptance criteria pass. Never apply unreviewed migrations to production.
