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

## Phase 1 persistence

- `web/data.js` is the browser-side data adapter. It uses only the Supabase publishable key and the authenticated user's session.
- The adapter reads the signed-in user's profile, active couple context, shared events, RLS-visible diary entries and moods, the user's own cycle record, consent settings, and the consent-gated estimated partner cycle view.
- Writes are scoped to the current user and active couple. Profile updates are owner-only; diary visibility is explicit; mood and cycle sharing require consent; raw cycle dates are never returned to the partner.
- The couple context RPC returns only the active partner's display name and nickname, not private profile fields.
- Offline and sync-error states are visible. Failed writes are not reported as saved and are not silently copied into browser storage.
- The data adapter is separated from the HTML UI and has Node unit tests; PostgreSQL CI exercises synthetic two-user RLS boundaries.

## Current limitations

- A real Telegram-to-Supabase browser sign-in and two-account acceptance run still requires a disposable Supabase project, deployed Edge Function/Auth hook configuration and disposable Telegram accounts.
- Daily questions, notification delivery, and reminder scheduling are not implemented in the current bot adapter.
- Profile photo upload, full consent management, invitation management and account lifecycle UI remain later phases.
- The frontend still has a single HTML view/controller file. Persistence is modularized, but full component-level frontend modularization is deferred to avoid a framework migration during the security integration phase.

## Environments

Use separate Supabase projects for disposable CI/development and production. Never use production data in tests. Production migrations require a reviewed release process and a tested backup/restore path.
