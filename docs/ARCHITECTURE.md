# Wanger Couples Architecture

## Status

This document describes the current repository state on `phase-0-stabilization`. It is an implementation map, not a claim that the product is production-ready.

## System boundaries

- **Telegram Bot (`bot/`)**: trusted server-side adapter for Telegram commands and invitation flow.
- **Telegram Mini App (`web/`)**: browser UI opened inside Telegram. It must treat all client input as untrusted.
- **Supabase Auth**: application identity/session provider.
- **Supabase Edge Function (`supabase/functions/tg-auth/`)**: validates Telegram WebApp `initData` and exchanges it for an application auth credential.
- **PostgreSQL (`supabase/migrations/`)**: canonical persistence layer, constraints, security-definer RPCs and RLS.
- **GitHub Actions (`.github/workflows/ci.yml`)**: syntax, migration/RLS and HMAC-vector checks.

## Authentication flow (implemented, integration still unverified)

1. The Mini App reads Telegram's `initData` from the Telegram WebApp SDK.
2. The browser sends the signed value to `tg-auth`.
3. The Edge Function checks request origin/method/content type/body size, parses unique fields, verifies Telegram HMAC and rejects stale/future timestamps.
4. It applies a database-backed rate limit and one-time replay reservation.
5. It creates or finds the Auth user bound to the Telegram ID in admin-controlled `app_metadata`, ensures a matching profile, and returns the Supabase magic-link verification material.
6. The client must exchange that material for a session. This complete browser-to-Edge-to-Auth flow still requires a real Telegram/Supabase end-to-end test.

## Data access

- PostgreSQL is the source of truth.
- RLS is the authorization boundary for authenticated client access.
- Service-role credentials are server-only and must never be shipped to the Mini App.
- Couple membership and consent are separate concepts. Membership alone must not imply consent to share private data.
- Leaving a couple revokes active sharing consents and unused invitations in the database.
- The legacy schema is reference-only and must not be applied.

## Current limitations

- The Mini App's feature persistence is intentionally disabled pending per-feature RLS-safe integration. Current UI writes are session-only.
- Daily questions, notification delivery, and reminder scheduling are not implemented in the current bot adapter.
- The repository does not yet contain a browser E2E suite or real Telegram/Supabase integration suite.
- The single-file HTML/JavaScript frontend is a temporary MVP structure; modularization should happen incrementally when feature integration begins.

## Environments

Use separate Supabase projects for disposable CI/development and production. Never use production data in tests. Production migrations require a reviewed release process and a tested backup/restore path.
