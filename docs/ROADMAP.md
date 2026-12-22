# Wanger Couples Roadmap

This roadmap distinguishes implemented code and automated checks from external acceptance and release gates. A checked implementation item does not imply a live deployment or real-user acceptance.

## Phase 0 — Architecture stabilization

- [x] Establish the integration baseline, architecture, privacy and security documentation.
- [x] Add CI for Python/inline JavaScript, PostgreSQL/RLS and Deno/HMAC checks.
- [ ] Change repository visibility from public to private.
- [ ] Enforce branch protection/ruleset on `main` (required CI; block force-push and deletion).
- [ ] Review and merge the complete PR chain in dependency order after acceptance gates pass.
- [ ] Complete real Telegram/Supabase authentication and Auth-hook checks with disposable accounts.

## Phase 1 — Safe frontend/backend integration

- [x] Persist profile, mood, diary, events, cycle and relationship-date data through authenticated Supabase/RLS paths.
- [x] Add loading, offline, retry and synchronization-error states.
- [x] Add frontend adapter and PostgreSQL two-user/RLS tests.
- [ ] Verify data survives Telegram sign-out/re-authentication against disposable Supabase.
- [ ] Complete two-account browser acceptance.

## Phase 2 — Privacy and relationship lifecycle

- [x] Consent management and consent history.
- [x] Invitation revocation, leave-couple and relationship event history.
- [x] RLS-respecting data export and JWT-protected account deletion.
- [x] Private profile-photo Storage policies and cleanup behavior.
- [x] Bounded operational retention function and scheduled workflow.
- [x] Automated SQL/RLS regression tests.
- [ ] Apply migrations and deploy the deletion function to disposable Supabase; test with disposable Telegram users.
- [ ] Configure retention workflow secrets and verify a scheduled/manual run.
- [ ] Record provider backup and platform-log retention settings.

## Phase 3 — Core couple experience

- [x] Authenticated Home, Mood, Diary, Events and Profile flows.
- [x] Recurring birthdays, anniversaries and custom events.
- [x] Privacy-safe daily miss-you signal with aggregate-only exposure.
- [x] Persian/English localization, IANA timezone preferences and timezone-aware date boundaries.
- [x] Mobile accessibility improvements and frontend/PostgreSQL regression tests.
- [ ] Complete real-device Persian RTL, accessibility and two-user usability acceptance.

## Phase 4 — Daily questions

- [x] Bilingual question bank with five categories and 30 original prompts.
- [x] Stable couple-local daily question selection.
- [x] One answer per active member/day; first answer hidden until both current partners respond.
- [x] Timezone and local delivery-time preferences.
- [x] Fifteen-minute scheduler enqueues deduplicated Outbox reminders.
- [x] Mini App question, answer, completion and settings flows.
- [x] PostgreSQL privacy/timezone/re-pairing/scheduler tests and frontend adapter tests.
- [ ] Apply migration to disposable Supabase and test with two disposable accounts.
- [ ] Configure workflow secrets and verify manual/scheduled enqueue.

## Phase 5 — Notifications

- [x] Trusted Telegram Outbox worker and daily-question delivery adapter.
- [x] Per-claim lease tokens, stale-lease recovery and stale-worker protection.
- [x] Bounded exponential retry/backoff, Telegram RetryAfter handling and permanent-error dead lettering.
- [x] Per-user IANA timezone, quiet hours and notification opt-in controls.
- [x] Worker rechecks active membership, question enablement and answer state before delivery.
- [x] Unit and PostgreSQL tests for quiet hours, DST, retry/dead-letter and lease behavior.
- [ ] Run disposable two-user Telegram acceptance tests (success, cancellation, quiet hours, 429, blocked user, stale lease).
- [ ] Verify bot-host dead-letter logs and live alerts.
- [ ] Confirm delivery behavior on the actual bot host before production enablement.

Telegram Bot API `sendMessage` has no idempotency key. A crash after Telegram accepts a message but before Outbox acknowledgement can still cause a duplicate; exactly-once delivery is not promised.

## Phase 6 — Release readiness

- [x] Bot liveness/readiness endpoints and container health check.
- [x] Static release preflight and optional protected-runtime environment validation.
- [x] CI health tests, preflight, Python compilation, shell validation and Docker build.
- [x] Guarded disposable-database restore rehearsal script.
- [x] Staging performance-inspection script.
- [x] Operations runbook for alerting, incident containment, rollback, restore and opt-in pilot.
- [ ] Browser E2E and full two-user Telegram/Supabase acceptance.
- [ ] External dependency/security audit and provider-dashboard review.
- [ ] Execute provider-generated backup restore rehearsal on disposable infrastructure.
- [ ] Run representative staging load tests and record latency/throughput.
- [ ] Configure live alerts and complete incident/rollback drill.
- [ ] Run a small opt-in pilot and triage issues.

## Cross-phase integration and release gates

- [x] Reconcile the Phase 3 → Phase 4 branch history in integration branch `phase-3-4-integration` (PR #8); both push and pull-request CI passed. The original Phase 4 PR remains a historical Draft and is not the integration path.
- [ ] Revalidate the complete migration chain in timestamp order on a clean disposable database.
- [ ] Review the integrated Phase 3–6 PR chain (#8, #9, and the Phase 6 integration PR) and confirm each base/head dependency before merging. Phase 5 integration PR #9 has passed both push and pull-request CI at head `8ad38d2a2ebc4fe7c18b7881ab619edca9024079`. Phase 6 integration PR #10 passed all three pull-request CI jobs and its push CI at head `989e0e5df70693ba34d92adfe5d5b5340201f6bc`. Follow-up review changes are now at `e6ad6b6e979e52d4b999f3e86579c4279907ec53`; CI for the follow-up commit must be run manually.
- [ ] Verify all required secrets exist in protected environments; never copy secret values into GitHub files or logs.
- [ ] Only after all acceptance gates pass: make the repository private, protect `main`, merge PRs in order, and approve a staged release. No PR is merged and no live environment is deployed by this integration work.

A phase is release-complete only when implementation, automated tests, documentation and its external acceptance criteria are all satisfied. CI success alone is not production approval.
