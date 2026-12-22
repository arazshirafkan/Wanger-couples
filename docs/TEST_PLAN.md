# Wanger Couples — Integrated Acceptance Test Plan

## 1. Purpose and safety boundary

This plan validates the combined Phase 0–6 implementation in a disposable staging environment. It is not permission to test against production.

Required test assets:
- One disposable Supabase project with Auth, Database, Storage and Edge Functions enabled.
- One dedicated Telegram test bot whose token is stored only in trusted secret storage.
- Two disposable Telegram accounts, User A and User B, plus an optional third account for outsider checks.
- A staging Mini App origin configured exactly in the Edge Function `ALLOWED_ORIGIN`.
- A clean database backup before each destructive test cycle.

Never use real relationship data, real profile photos, production credentials or personal Telegram accounts for destructive acceptance tests. Do not paste secrets into GitHub, CI logs or this document.

## 2. Environment preparation

- [ ] Create or identify a disposable Supabase project and record its project reference in a private test record.
- [ ] Configure server-only bot secrets: `BOT_TOKEN`, `APP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.
- [ ] Configure Edge Function secrets: `BOT_TOKEN`, `ALLOWED_ORIGIN`, `PROJECT_URL`, `SERVICE_ROLE_KEY`.
- [ ] Configure GitHub Actions secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only after verifying the repository and workflow access.
- [ ] Deploy `tg-auth` and `delete-account` to the disposable project with JWT verification enabled for account deletion.
- [ ] Apply all migrations in filename/timestamp order to a clean disposable database.
- [ ] Verify Auth custom access-token hook configuration and expected claims.
- [ ] Build and start the bot from the integrated branch; verify `/livez` returns success and `/readyz` changes to ready only after startup.
- [ ] Confirm the Mini App uses only the Supabase publishable key; scan browser assets and logs for service-role keys or bot tokens.
- [ ] Capture CI run URLs, migration versions and staging revision in the private test record.

## 3. Authentication and relationship lifecycle

### Telegram authentication
- [ ] User A opens the Mini App from the dedicated test bot.
- [ ] Verify Telegram initData is validated server-side and a Supabase session is established.
- [ ] Reject tampered initData, expired auth_date, replayed payload and disallowed Origin.
- [ ] Sign User A out, reopen the Mini App and verify a fresh session is established.
- [ ] Repeat for User B.
- [ ] Verify a non-Telegram browser cannot bypass the Mini App gate.

### Invitations and membership
- [ ] User A creates a couple and receives a one-use invitation.
- [ ] User B accepts the invitation and both users see the same couple context.
- [ ] Attempt to reuse the invitation, use an expired invitation and use a revoked invitation; all must fail.
- [ ] User C attempts to access the couple; all protected reads and writes must be denied.
- [ ] User A revokes a pending invitation and verify it cannot be accepted.
- [ ] User B leaves the couple; verify active membership and sharing grants are revoked for both users as designed.
- [ ] Re-pair the couple space with a new disposable user and verify former-member content is not exposed.

## 4. Core couple experience (Phases 1–3)

### Profile and preferences
- [ ] Update display name, nickname, birthday, locale and IANA timezone.
- [ ] Verify valid `fa`/`en` locales and valid IANA zones persist across reload and sign-out/re-authentication.
- [ ] Verify invalid timezone and unsupported locale are rejected without partial updates.
- [ ] Verify Persian RTL direction, translated core navigation and readable mobile layout.
- [ ] Verify keyboard navigation, visible focus, semantic tabs, 44px touch targets and reduced-motion behavior.

### Mood and consent
- [ ] User A saves a mood while sharing is disabled; User B must not see it.
- [ ] User A explicitly enables mood sharing; verify the allowed mood data becomes visible to User B.
- [ ] Revoke consent and verify future reads immediately stop exposing mood updates.
- [ ] Verify consent history records grant and revocation.
- [ ] Verify notes and partner data are not exposed through unrelated RPCs or browser payloads.

### Diary
- [ ] User A creates a private diary entry; User B cannot read it.
- [ ] User A creates a shared diary entry; User B can read it.
- [ ] Verify changing visibility follows the database policy and never exposes private entries.
- [ ] Verify entries survive reload and re-authentication.

### Events and dates
- [ ] Create birthday, anniversary and custom events.
- [ ] Verify recurring dates use the selected IANA timezone and display correct upcoming/past dates.
- [ ] Test a year boundary and a leap-day birthday.
- [ ] Verify relationship start date updates are membership-checked and future dates are rejected.

### Miss-you signal
- [ ] User A sends a miss-you signal and User B sees only the permitted aggregate count.
- [ ] Repeat from User A during the same couple-local day; a second signal must be rejected or reported as already sent.
- [ ] Repeat after the next couple-local day boundary.
- [ ] Verify the signal table is not directly readable by authenticated clients and no message text is exposed.
- [ ] Verify leaving/deleting a member clears or isolates old signals from a later pairing.

## 5. Daily questions (Phase 4)

- [ ] Verify the bilingual question bank and five categories are readable but not writable by ordinary clients.
- [ ] Verify one stable question is selected for each couple-local day.
- [ ] User A submits an answer; verify it is saved and visible to User A only.
- [ ] Before User B answers, verify User B cannot see User A's answer through table reads, RPCs, exports or browser state.
- [ ] User B submits an answer; verify both current members can now see the two answers.
- [ ] Attempt a duplicate answer from either user; it must fail.
- [ ] Verify empty, whitespace-only and oversized answers are rejected.
- [ ] Change the couple timezone and verify local-day boundaries update predictably.
- [ ] Test midnight boundaries and daylight-saving transitions in at least one DST-observing zone.
- [ ] Disable daily questions and verify the UI and scheduler stop producing new reminders.
- [ ] Re-pair the couple space and verify no former partner's answer becomes visible to the new partner.
- [ ] Verify data export includes only the caller's own answer and the relevant prompt/category.

## 6. Notifications (Phase 5)

- [ ] Enable daily-question notifications for User A and User B.
- [ ] Verify disabled notification kinds do not send.
- [ ] Verify a user who already answered does not receive a reminder.
- [ ] Verify a question disabled at couple level cancels or suppresses reminders.
- [ ] Verify normal successful Telegram delivery and Mini App launch button.
- [ ] Set quiet hours spanning midnight; verify reminders are deferred until the end of the quiet interval.
- [ ] Verify equal quiet-hours start/end disables the quiet window.
- [ ] Verify timezone changes and a DST transition do not send inside quiet hours.
- [ ] Simulate Telegram 429/RetryAfter and verify bounded deferral without consuming an inappropriate retry.
- [ ] Simulate a permanent Telegram error/blocked bot and verify dead-letter behavior.
- [ ] Simulate worker interruption and stale lease recovery; stale workers must not acknowledge a newer lease.
- [ ] Verify `notification_dead_letters_present` is emitted and the bot host alert fires.
- [ ] Record the duplicate-delivery limitation: Telegram sendMessage has no idempotency key, so exactly-once delivery is not guaranteed.

## 7. Privacy, export, storage and account deletion (Phase 2)

- [ ] Verify profile photos are stored in the private bucket with the configured size/MIME allowlist.
- [ ] Verify only the owner can upload/delete and only the active partner can read the photo.
- [ ] Verify object URLs are revoked on reload, relationship end and app backgrounding.
- [ ] Export User A's data and verify it contains only data the user is authorized to access and private records owned by A.
- [ ] Confirm invitation token hashes and service-role credentials never appear in exports.
- [ ] Delete User B using the exact confirmation flow and a valid JWT.
- [ ] Verify private/user-owned records and profile photo are purged, active membership/sharing grants are revoked and shared diary authorship is anonymised as documented.
- [ ] Verify User A's permitted shared history remains available.
- [ ] Verify wrong Origin, missing/invalid JWT and missing exact confirmation are rejected.
- [ ] Verify provider-managed backups and logs follow the documented retention window; deletion from the live database does not imply immediate deletion from existing backups.

## 8. Operational readiness (Phase 6)

- [ ] Verify `/livez` during normal operation and while readiness is false.
- [ ] Verify `/readyz` is false before bot initialization and true only after startup completes.
- [ ] Verify health server closes cleanly during shutdown.
- [ ] Run static release preflight and verify it catches a deliberately introduced test-only service-role credential without printing its value.
- [ ] Verify public Supabase anon/publishable keys are not falsely classified as service-role credentials.
- [ ] Generate a provider backup and execute the restore rehearsal only against a confirmed blank disposable database.
- [ ] Verify restored tables, Auth configuration and Storage objects according to the provider's backup capabilities.
- [ ] Run a representative staging load test; record concurrency, request mix, p50/p95/p99 latency, error rate and Outbox backlog.
- [ ] Configure live alerts for health failure, dead letters, failed scheduled jobs and abnormal Outbox growth.
- [ ] Run an incident containment and rollback drill; record who approved each action and the recovery time.
- [ ] Run a small opt-in pilot only after all prior gates pass.

## 9. Evidence and exit criteria

For every test, record:
- Test ID and date/time (UTC).
- Staging revision/commit SHA and migration version.
- Disposable account(s) used (aliases only, never personal identifiers).
- Expected result and observed result.
- Pass/fail/blocked status.
- CI run, log or screenshot reference with secrets and personal data redacted.
- Bug/issue reference and retest result.

Release acceptance requires:
- All automated CI jobs green on the final integrated commit.
- No unresolved critical/high security or privacy defects.
- All authentication, two-user privacy, lifecycle, question and notification scenarios pass.
- Backup restore, alerts, rollback and performance checks are evidenced.
- Repository visibility and branch protection are configured.
- A human owner explicitly approves the pilot and production release.

A test that has not been run in the disposable environment remains **not tested**, even if a matching synthetic CI test passes.
