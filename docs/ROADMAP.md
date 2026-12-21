# Wanger Couples Roadmap

This roadmap separates implemented foundations from product capabilities that remain incomplete.

## Phase 0 — Architecture stabilization

- [x] Identify the integration branch and compare it with `main`.
- [x] Document current system boundaries and implemented controls.
- [x] Record privacy principles and deployment requirements.
- [x] Record CI scope and release blockers.
- [ ] Resolve repository visibility.
- [ ] Enforce branch protection/ruleset on `main`.
- [ ] Review the full integration diff and merge it through an approved PR.
- [ ] Complete a real Telegram/Supabase authentication test.

## Phase 1 — Safe frontend/backend integration

- [x] Implement RLS-safe profile reads and updates.
- [x] Persist mood updates, with explicit opt-in consent for partner visibility.
- [x] Persist diary entries with shared/private visibility.
- [x] Persist couple events.
- [x] Persist owner-only cycle records and consent-gated estimated partner views.
- [x] Persist the relationship start date through a membership-checked RPC.
- [x] Add loading, error, retry and offline states; do not silently fall back to local-only writes.
- [x] Add deterministic frontend data-mapping tests.
- [x] Expand PostgreSQL tests for profile, event, diary, mood, cycle and membership boundaries.
- [ ] Verify data survives a real Telegram sign-out/re-authentication cycle against a disposable Supabase project.
- [ ] Run browser acceptance with two real disposable Telegram test accounts.

Phase 1 code and database tests are implemented on `phase-1-persistence`. Phase 2 code and database tests are implemented on `phase-2-privacy-lifecycle` and are not yet merged or deployed. The two final checks require a configured disposable Supabase environment and Telegram test accounts; CI's synthetic two-user PostgreSQL tests are not a substitute for that external integration test.

## Phase 2 — Privacy and relationship lifecycle

- [x] Dedicated consent-management UI and per-user consent history.
- [x] Invitation management and revocation UI.
- [x] Leave-couple flow with revocation of both partners' grants.
- [x] Account deletion Edge Function and private-data cascade/anonymisation behavior.
- [x] RLS-respecting JSON data export.
- [x] Private profile photo storage with owner-write and active-partner-read policies.
- [x] Bounded retention function for replay hashes, rate limits, sessions and notification outbox.
- [x] Daily GitHub Actions retention workflow (requires repository secrets and merge to default branch).
- [x] Automated SQL tests for lifecycle, consent, export, storage and retention.
- [ ] Deploy Phase 2 migration and account deletion function to disposable Supabase and test with disposable Telegram users.
- [ ] Configure GitHub Actions retention secrets and verify a scheduled/manual run.
- [ ] Set and document provider backup/platform-log retention.

## Phase 3 — Core couple experience

- [ ] Complete Home, Mood, Diary, Events and Profile flows.
- [ ] Anniversary and birthday support.
- [ ] Missing-you counter.
- [ ] Persian/English localization and timezone behavior.
- [ ] Mobile accessibility and usability pass.

## Phase 4 — Daily questions

- [x] Bilingual question bank with five categories and 30 original prompts.
- [x] Couple-local daily question selection with stable one-question-per-couple/day assignment.
- [x] One answer per active member per question/day; duplicate submissions are rejected.
- [x] First answer stays private; both answers are revealed only after both active partners submit.
- [x] Shared IANA timezone and configurable local reminder time.
- [x] Fifteen-minute scheduler queues deduplicated outbox reminders after the couple-local delivery time.
- [x] Mini App Questions tab, answer submission, completion state and schedule settings.
- [x] PostgreSQL two-user RLS/domain tests and frontend adapter tests.
- [ ] Deploy Phase 4 migration to disposable Supabase and test schedule/answer behavior with two disposable Telegram accounts.
- [ ] Configure GitHub Actions Supabase secrets and verify a scheduled/manual daily-question enqueue run.
- [x] Telegram delivery is implemented in Phase 5; Phase 4 remains the enqueue-only scheduler.

## Phase 5 — Notifications

- [x] Trusted Telegram outbox worker running alongside the bot process.
- [x] Telegram delivery adapter for daily-question reminders.
- [x] Fresh lease tokens, stale-lease recovery and stale-worker completion protection.
- [x] Bounded exponential retry/backoff, Telegram RetryAfter support and permanent-error dead lettering.
- [x] Per-user IANA timezone, quiet hours and enabled notification-kind preferences.
- [x] Mini App controls for personal quiet hours and daily-question notification opt-in.
- [x] Worker rechecks active membership, question enablement and answer state before delivery.
- [x] Dead-letter count log events and operational alert instructions.
- [x] Unit tests for overnight quiet hours, boundaries and DST transition.
- [ ] Run disposable two-user Telegram acceptance tests and verify bot-host log alerts.
- [ ] Confirm delivery behavior on the actual bot host before production enablement.

Telegram Bot API does not provide an idempotency key for sendMessage. A crash after Telegram accepts a message but before the outbox acknowledgement can still cause a duplicate; the worker uses leased claims and stale-worker protection but does not promise exactly-once delivery.

## Phase 6 — Release readiness

- [x] Bot liveness/readiness endpoints and container health check.
- [x] Static release preflight and optional protected-runtime environment validation.
- [x] CI health endpoint tests and static preflight.
- [x] Backup restore rehearsal script guarded for blank disposable targets.
- [x] Staging performance inspection script.
- [x] Monitoring signals, incident containment, rollback and pilot runbook.
- [x] Security review checklist and explicit remaining release blockers.
- [ ] Browser E2E and two-user Telegram/Supabase acceptance (deferred to final integrated test/debug pass).
- [ ] External dependency/security audit and review of actual provider settings.
- [ ] Execute restore rehearsal using a provider-generated backup in disposable infrastructure.
- [ ] Run representative staging load tests and record measured latency/throughput.
- [ ] Configure live alerts and verify incident/rollback drill.
- [ ] Small opt-in pilot followed by issue triage after all blockers are signed off.

Phase 6 tooling and runbooks are implemented. The phase is not release-approved until the deferred real-environment checks above are completed.

A phase is complete only when its code, tests, documentation and acceptance criteria are all satisfied.
