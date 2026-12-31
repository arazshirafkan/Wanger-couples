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

- [ ] Implement RLS-safe profile reads and updates.
- [ ] Persist mood updates.
- [ ] Persist diary entries and visibility settings.
- [ ] Persist events.
- [ ] Persist cycle records and consent-gated partner views.
- [ ] Add loading, error, retry and offline states.
- [ ] Verify data survives sign-out/re-authentication.
- [ ] Add two-user browser acceptance tests.

## Phase 2 — Privacy and relationship lifecycle

- [ ] Consent-management UI.
- [ ] Invitation management and revocation UI.
- [ ] Leave-couple flow.
- [ ] Account deletion and data export flows.
- [ ] Profile photo storage with ownership policies.
- [ ] Retention and deletion behavior for logs and backups.

## Phase 3 — Core couple experience

- [ ] Complete Home, Mood, Diary, Events and Profile flows.
- [ ] Anniversary and birthday support.
- [ ] Missing-you counter.
- [ ] Persian/English localization and timezone behavior.
- [ ] Mobile accessibility and usability pass.

## Phase 4 — Daily questions

- [ ] Question bank and categories.
- [ ] Daily scheduling.
- [ ] One answer per user per question/day.
- [ ] Hide the first answer until both partners answer.
- [ ] Timezone-aware delivery and completion state.

## Phase 5 — Notifications

- [ ] Outbox worker.
- [ ] Telegram delivery adapter.
- [ ] Idempotency and retry/backoff tests.
- [ ] Quiet hours and per-category notification preferences.
- [ ] Dead-letter monitoring and operational alerts.

## Phase 6 — Release readiness

- [ ] Browser E2E and two-user acceptance.
- [ ] Security and privacy review.
- [ ] Load/performance checks.
- [ ] Backup/restore rehearsal.
- [ ] Monitoring, incident and rollback procedures.
- [ ] Small opt-in pilot followed by issue triage.

A phase is complete only when its code, tests, documentation and acceptance criteria are all satisfied.
