# Wanger Couples

Private couples companion app built around a Telegram Bot, Telegram Mini App, and Supabase.

## Repository layout

- `bot/`: Telegram bot source and runtime requirements.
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

## Bot configuration

Copy `bot/.env.example` to a local `.env` file and fill in values locally. Do not commit the resulting `.env` file.

Required environment variables are documented in `bot/.env.example`. The bot currently uses a service-role Supabase client, so its credentials must exist only in the trusted server environment.

## Local checks

Python syntax check:

```bash
python -m compileall -q bot
```

This checks syntax only. It does not test Telegram behavior, database permissions, RLS, invitation races, or notification delivery.

## Branch workflow

Make changes on a feature branch, review the diff, run automated tests against disposable infrastructure, and merge into `main` only after all acceptance criteria pass. Never apply unreviewed migrations to production.
