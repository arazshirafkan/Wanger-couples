# Wanger Couples Architecture

## Status

This document describes the implementation through `phase-3-core-experience`. Phase 0/1/2/3 are review branches and are not merged or deployed; this is an implementation map, not a production-readiness claim.

## System boundaries

- **Telegram Bot (`bot/`)**: trusted server-side adapter for Telegram commands and invitation flow.
- **Telegram Mini App (`web/`)**: browser UI opened inside Telegram. It must treat all client input as untrusted.
- **Supabase Auth**: application identity/session provider.
- **Supabase Edge Functions (`supabase/functions/`)**: `tg-auth` validates Telegram WebApp `initData`; `delete-account` validates the signed-in user and performs server-side Auth deletion.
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

## Phase 2 privacy and relationship lifecycle

- `set_consent` writes only effective changes to `sharing_consent_events`; users can read their own consent history, never their partner's.
- `get_my_couple_lifecycle` returns the current user's active couple summary and only their own pending invitation metadata. It never returns token hashes.
- `relationship_membership_events` records each join/leave transition so a leave-and-rejoin cycle does not overwrite the user's exportable relationship history.
- `revoke_my_invitation` and `leave_my_couple` are authenticated RPCs scoped to `auth.uid()`. Leaving revokes all couple consents and unused invitations.
- `export_my_data` is a security-invoker RPC. Safe history RPCs add relationship/invitation metadata without bypassing the caller's row-level permissions or exposing invitation hashes.
- Profile photos are stored in the private `profile-photos` bucket at `<user-uuid>/<random-file>`. Owner-only writes and active-partner reads are enforced by Storage RLS. The browser uses authenticated downloads and revokes in-memory object URLs on reload/session end.
- `delete-account` requires a Supabase JWT, exact allowed Origin and an explicit `DELETE` confirmation. It removes profile photo objects, invokes the service-only preparation RPC to end the relationship, and deletes the Auth user. Database cascades remove private records and anonymise shared diary authors.
- `purge_expired_operational_data()` applies bounded retention to Telegram replay hashes (24h), rate-limit counters (7d), sessions (30d), and notification outbox records (30d sent / 90d failed or dead). `.github/workflows/retention.yml` invokes it daily from `main` once the required GitHub Actions secrets are configured.

## Phase 3 core couple experience

- Home, Mood, Diary, Events and Profile use the authenticated Supabase adapter; writes are not cached as successful local-only changes.
- Shared events have explicit birthday, anniversary and custom types and repeat annually in the Mini App's upcoming-date view. The relationship start date remains a couple-level field.
- miss_you_signals stores at most one signal per active user/couple/local day. The authenticated RPC returns aggregate counts only; no message text or partner activity history is exposed.
- update_my_preferences validates the selected IANA timezone and fa/en locale, then updates the profile and relationship date in one database transaction. A trigger rejects invalid profile timezones.
- Date boundaries for upcoming dates and daily signals use the selected timezone. Persian mode sets document language and RTL direction and translates common navigation/control labels.
- Mobile usability includes larger touch targets, keyboard activation for custom selection controls, semantic tab roles, live status announcements, visible focus and reduced-motion handling.
- Automated checks cover preference validation, event typing, daily signal RPC calls, daily uniqueness and two-member aggregate visibility. Real-device Telegram/browser acceptance remains a release gate.

## Current limitations

- A real Telegram-to-Supabase browser sign-in and two-account acceptance run still requires a disposable Supabase project, deployed Edge Function/Auth hook configuration and disposable Telegram accounts.
- Daily questions, notification delivery, and reminder scheduling are not implemented in the current bot adapter.
- The Phase 2 browser controls and database primitives are implemented but still require deployment and real Supabase/Telegram acceptance tests.
- The frontend still has a single HTML view/controller file. Persistence is modularized, but full component-level frontend modularization is deferred to avoid a framework migration during the security integration phase.

## Environments

Use separate Supabase projects for disposable CI/development and production. Never use production data in tests. Production migrations require a reviewed release process and a tested backup/restore path.


## Phase 4 daily questions

- `question_categories` and `daily_questions` provide a seeded bilingual question bank. The initial bank contains 30 original prompts across five categories.
- Each couple has one IANA timezone, local reminder time and enable/disable preference. New couples inherit the creator's valid profile timezone; existing couples are backfilled from their earliest active member.
- `ensure_daily_question` creates one stable question-log entry per couple-local calendar day. The question is shared by the couple, not independently randomized per partner.
- `submit_daily_answer` accepts one non-empty answer per authenticated member/day. The database primary key prevents duplicates and the RPC rejects repeat submissions.
- `get_daily_question` returns the caller's answer immediately but does not return the partner's answer until both current active members have answered. RLS on `answers` independently enforces the same rule and filters out former members' answers if a couple later re-pairs.
- `enqueue_due_daily_questions` inserts one deduplicated outbox row per active partner after the configured local reminder time. The GitHub Actions workflow invokes it every 15 minutes using server-side repository secrets.
- The scheduler only enqueues reminders. Phase 5 will implement the outbox worker, Telegram delivery, retries and quiet-hour preferences.

## Phase 5 notification delivery

- The trusted Telegram bot process runs a bounded outbox worker using its server-only Supabase service key. It claims rows with PostgreSQL `FOR UPDATE SKIP LOCKED`; each claim receives a fresh lease token.
- A worker can complete or defer only the row and lease token it claimed. Stale leases can be reclaimed after five minutes. Retryable failures use capped exponential backoff; Telegram rate-limit responses honor the supplied retry delay; permanent Telegram errors move directly to the dead-letter state.
- Per-user notification preferences store an IANA timezone, quiet-hours interval and enabled notification kinds. Quiet-hour deferrals do not consume a delivery attempt. Equal quiet-hours start/end values disable the quiet window.
- The daily-question adapter rechecks current membership, couple enablement and the user's answer before sending. It sends only the question prompt, never either partner's answer.
- Dead-letter counts are emitted as operational log events. Configure the bot host's log alerting on `notification_dead_letters_present`; no external alert provider is assumed to exist.
- Telegram's sendMessage API has no idempotency key. A process crash after Telegram accepts a message but before the database acknowledgement can still cause a duplicate after lease expiry. The database lease prevents concurrent stale workers from overwriting newer claims, but cannot provide mathematically exactly-once delivery.

## Phase 6 operational boundary

- `bot/health.py` provides minimal `/livez` and `/readyz` checks. Readiness becomes true only after bot initialization and worker scheduling; endpoints return no personal data or credentials.
- `scripts/release_preflight.py` provides static repository checks and optional protected-runtime environment validation.
- Backup restore and performance inspection scripts are opt-in and require a disposable target/explicit confirmation.
- Operational alerts, incident containment, rollback and pilot policy are documented in `docs/OPERATIONS.md`.
