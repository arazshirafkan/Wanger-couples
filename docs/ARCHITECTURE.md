# Wanger Couples Architecture

## Status

The `phase-6-integration` branch contains the integrated implementation for Phases 0–6. The implementation is represented by a dependency-ordered pull-request chain and has not yet been merged into `main` or deployed to a live Supabase/Telegram environment. This document describes the integrated code baseline, not production readiness.

## System boundaries

- **Web App (`web/`)**: standalone responsive browser UI. No Telegram SDK is loaded; all client input remains untrusted.
- **Telegram Bot (`bot/`)**: optional server-side adapter for legacy Telegram commands and notification delivery. It is not required for the web-first release.
- **Supabase Auth**: email/password identity and session provider. The stable application identity is `auth.uid()`.
- **Supabase Edge Functions (`supabase/functions/`)**: `delete-account` performs JWT-protected account deletion. `tg-auth` remains an optional Telegram-only adapter and is not called by the web client.
- **PostgreSQL (`supabase/migrations/`)**: canonical persistence layer, constraints, RLS and narrowly scoped RPCs.
- **GitHub Actions (`.github/workflows/`)**: CI, daily-question enqueueing and operational-data retention. Scheduled jobs require server-side repository secrets.

## Authentication flows (implementation branch; live integration unverified)

### Web-first flow
1. The browser initializes Supabase Auth with PKCE, persistent sessions and the public publishable key.
2. Users sign up with email/password, verify their email, sign in, request password recovery and sign out through Supabase Auth.
3. A database trigger creates a profile for each new Auth user. `profiles.tg_id` is nullable; the stable application identity remains `auth.uid()`.
4. A one-time invitation token is generated in the browser. Only its SHA-256 hash is sent to authenticated RPCs and stored in PostgreSQL.
5. The invitation RPC creates a couple if needed, enforces a two-member maximum and accepts an invitation only after the signed-in user explicitly confirms it.

### Optional Telegram adapter
Telegram `initData` verification remains isolated in `tg-auth`. It is not loaded or called by the web-first frontend. Telegram identity is optional metadata and never replaces `auth.uid()` as the application identity.

## Data access and security boundaries

- PostgreSQL is the source of truth.
- RLS is the authorization boundary for authenticated client access.
- Service-role credentials are server-only and must never be shipped to the web app.
- Couple membership and consent are separate concepts. Membership alone must not imply consent to share private data.
- Leaving a couple revokes active sharing consents and unused invitations.
- The legacy schema is reference-only and must not be applied.
- Migrations must be applied in timestamp order to a disposable environment before any production change.

## Phase 1 — Authenticated persistence

- `web/data.js` is the browser-side data adapter. It uses only the Supabase publishable key and the authenticated user's session.
- The adapter reads the signed-in user's profile, active couple context, shared events, RLS-visible diary entries and moods, the user's own cycle record, consent settings, and the consent-gated estimated partner cycle view.
- Writes are scoped to the current user and active couple. Profile updates are owner-only; diary visibility is explicit; mood and cycle sharing require consent; raw cycle dates are never returned to the partner.
- The couple-context RPC returns only the active partner's display name and nickname, not private profile fields.
- Offline and sync-error states are visible. Failed writes are not reported as saved and are not silently copied into browser storage.
- The data adapter is separated from the HTML UI and has Node unit tests; PostgreSQL CI exercises synthetic two-user RLS boundaries.

## Phase 2 — Privacy and relationship lifecycle

- `set_consent` writes only effective changes to `sharing_consent_events`; users can read their own consent history, never their partner's.
- `get_my_couple_lifecycle` returns the current user's active couple summary and only their own pending invitation metadata. It never returns token hashes.
- `relationship_membership_events` records each join/leave transition so a leave-and-rejoin cycle does not overwrite the user's exportable relationship history.
- `revoke_my_invitation` and `leave_my_couple` are authenticated RPCs scoped to `auth.uid()`. Leaving revokes couple consents and unused invitations.
- `export_my_data` is a security-invoker RPC and does not expose invitation token hashes.
- Profile photos are stored in the private `profile-photos` bucket. Owner-only writes and active-partner reads are enforced by Storage RLS. The browser uses authenticated downloads and revokes in-memory object URLs.
- `delete-account` requires a Supabase JWT, exact allowed Origin and an explicit `DELETE` confirmation. It removes profile photo objects, prepares relationship cleanup, and deletes the Auth user. Database cascades remove private records and anonymise shared diary authors.
- `purge_expired_operational_data()` applies bounded retention to Telegram replay hashes (24h), rate-limit counters (7d), sessions (30d), and notification outbox records (30d sent/cancelled and 90d failed/dead). The retention workflow invokes it daily from `main` after its secrets are configured.

## Phase 3 — Core couple experience

- Home, Mood, Diary, Events and Profile use the authenticated Supabase adapter; writes are not cached as successful local-only changes.
- Shared events have birthday, anniversary and custom types and repeat annually in the web app's upcoming-date view.
- `miss_you_signals` stores at most one signal per active user/couple/local day. The authenticated RPC returns aggregate counts only; no message text or partner activity history is exposed.
- `update_my_preferences` validates the selected IANA timezone and `fa`/`en` locale, then updates profile and relationship date in one transaction.
- Date boundaries for upcoming dates and daily signals use the selected timezone. Persian mode sets document language and RTL direction and translates core controls.
- Mobile usability includes larger touch targets, keyboard activation, semantic tabs, live status announcements, visible focus and reduced-motion handling.
- Automated checks cover preference validation, event typing, daily signal RPC calls, uniqueness and two-member aggregate visibility. Real-device Telegram/browser acceptance remains a release gate.

## Phase 4 — Daily questions

- `question_categories` and `daily_questions` provide 30 original bilingual prompts across five categories.
- Each couple has one IANA timezone, local reminder time and enable/disable preference.
- `ensure_daily_question` creates one stable question-log entry per couple-local calendar day.
- `submit_daily_answer` accepts one non-empty answer per authenticated member/day. Database constraints prevent duplicates.
- `get_daily_question` returns the caller's answer immediately but withholds the partner's answer until both current active members have answered. RLS independently enforces the same rule and filters former members after re-pairing.
- `enqueue_due_daily_questions` inserts one deduplicated outbox row per active partner after the configured local reminder time. The GitHub Actions workflow invokes it every 15 minutes using server-side secrets.

## Phase 5 — Telegram notification delivery

- The trusted Telegram bot process runs a bounded outbox worker using its server-only Supabase service key. It claims rows with PostgreSQL `FOR UPDATE SKIP LOCKED`; each claim receives a fresh lease token.
- A worker can complete or defer only the row and lease token it claimed. Stale leases can be reclaimed after five minutes.
- Retryable failures use capped exponential backoff; Telegram rate-limit responses honor the supplied retry delay; permanent Telegram errors move to the dead-letter state.
- Per-user notification preferences store an IANA timezone, quiet-hours interval and enabled notification kinds. Quiet-hour deferrals do not consume a delivery attempt.
- The delivery adapter rechecks current membership, question enablement and the user's answer before sending. It sends only the question prompt, never either partner's answer.
- Dead-letter counts are emitted as operational log events. Bot-host alerting must be configured separately.
- Telegram's `sendMessage` API has no idempotency key. A process crash after Telegram accepts a message but before database acknowledgement can cause a duplicate after lease expiry; exactly-once delivery is not guaranteed.

## Phase 6 — Release readiness and operations

- `bot/health.py` provides minimal `/livez` and `/readyz` checks. Readiness becomes true only after bot initialization and worker scheduling; endpoints expose no personal data or credentials.
- `scripts/release_preflight.py` checks required release files and scans browser assets for recognizable service-key/JWT-shaped credentials. Optional environment validation runs only in a trusted runtime.
- Backup restore and performance inspection scripts are opt-in, require explicit non-production confirmation, and do not create or drop databases.
- `docs/OPERATIONS.md` defines monitoring, incident containment, rollback, restore rehearsal and opt-in pilot policy.
- `docs/TEST_PLAN.md` is the authoritative integrated acceptance matrix for Phases 0–6.

## Current limitations and release gates

- Real Telegram-to-Supabase browser sign-in and two-account acceptance still require a disposable Supabase project, deployed Edge Function/Auth-hook configuration and disposable Telegram accounts.
- The Phase 2 deletion function, Storage policies, Phase 4 scheduler and Phase 5 delivery worker require live staging verification.
- Provider backup/restore, performance, alerting, rollback and external security review have not been evidenced by CI.
- The frontend still has a single HTML view/controller file. Full component-level modularization is deferred to avoid a framework migration during the security integration phase.
- CI success proves only the automated checks described in the workflow. It does not prove live integration, real-device usability, production security or release readiness.

## Environments

Maintain separate disposable CI/development, staging and production environments. Never use production data in tests. Production migrations require a reviewed release operation and a tested backup/restore path.
