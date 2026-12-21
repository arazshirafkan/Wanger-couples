# Privacy and Data Handling

## Product principle

Wanger Couples handles intimate relationship content. Private-by-default behavior is required. A couple membership must never silently grant access to every field owned by the other person.

## Data categories visible in the current schema

- Account/profile identifiers and display information.
- Couple membership and invitation records.
- Diary entries.
- Mood updates.
- Events.
- Cycle records and derived partner-facing cycle information.
- Daily question prompts and answers. Each partner's daily answer is private until both active partners have submitted.
- Sharing-consent records.
- Notification delivery metadata.
- Authentication replay/rate-limit metadata.

Some of these categories can be highly sensitive. Do not populate production with real user information until access rules, retention, deletion and operational access have been reviewed.

## Access principles

- Users own their private records.
- Shared records are visible only under the relevant membership and visibility rules.
- Sensitive partner views require explicit, revocable consent.
- New diary entries are private unless the user explicitly selects shared visibility.
- Mood and estimated cycle-phase sharing are opt-in and revocable; raw cycle dates remain owner-only.
- Couple events are shared with active members of that couple. Birthday and anniversary entries are shared only when a member explicitly adds them to the shared events calendar; the profile birthday field remains owner-only.
- Daily miss-you signals contain no message text and are limited to one signal per active member per couple-local day. Partners see aggregate counts, not a timestamped activity feed.
- Consent must be checked at read time, not only when data is written; each user can inspect their own consent history.
- Leaving a couple revokes both partners' active sharing consents and unused invitations.
- Profile photos live in a private Storage bucket. The owner and current active partner can download them through authenticated Storage access; no long-lived signed URL is exposed.
- Account deletion removes private diary, cycle records, moods, consent history, sessions and Telegram authentication metadata; shared diary entries remain for the partner with the deleted author anonymised.
- Shared events remain available to a remaining active partner; ownership is nulled by the profile foreign key.
- Account deletion removes profile photo objects before deleting the Auth user. A retry is safe after partial storage cleanup.
- Service-role access is restricted to trusted server-side code.

## Daily question privacy (Phase 4)

- Daily question content is shared, but each answer is private by default.
- A user can submit only one answer for the couple-local question/day. The database enforces this independently of the browser UI.
- Answer reveal is limited to the two currently active members. Answers from a former partner remain hidden even if the same couple space later invites a different person.
- The first answer is not returned to the other partner. Both answers become visible only after both active members have answered.
- The couple uses one explicit IANA timezone to define the daily question date and reminder schedule; both partners see the same question/day.
- The daily-question scheduler writes only a deduplicated outbox item per active member. It does not send Telegram messages; Phase 5 delivery will handle that boundary.

## Phase 2 user-facing controls

- The Mini App includes a consent screen with current mood/cycle sharing states and the user's own change history.
- The relationship screen lists and revokes invitations created by the current user, and supports leaving the couple.
- Data export downloads a JSON copy through an authenticated, RLS-respecting RPC.
- Account deletion requires typing DELETE and calls a JWT-protected Edge Function.
- Profile photos use a private bucket with owner-only writes and active-partner authenticated reads.
- Derived cycle estimates remain explicitly labelled as estimates; exact dates are never exposed.

## Retention and backup limitations

- Telegram replay hashes: purge after 24 hours.
- Telegram rate-limit counters: purge after 7 days.
- Application session registry rows: purge after 30 days; account deletion removes the user's rows immediately.
- Sent notification outbox rows: purge after 30 days.
- Failed/dead outbox rows: purge after 90 days.
- Consent history remains for the lifetime of the account and is deleted with that account.
- `purge_expired_operational_data()` is service-role-only. `.github/workflows/retention.yml` invokes it daily at 03:17 UTC after the workflow is merged to the default branch; it requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` GitHub Actions secrets.
- Provider-managed database backups and platform logs are outside the SQL deletion transaction. Deleted records may remain in encrypted backups until the provider's configured backup-retention period expires. Set and document the actual retention window in the deployed Supabase project before launch.
- Platform/hosting logs must not contain diary text, cycle data, auth tokens or full request bodies. Configure log retention in each provider; this cannot be enforced by this SQL migration.

This document is an engineering privacy baseline, not legal advice or a completed privacy compliance assessment.

## Operational restrictions

- Use synthetic test data.
- Do not copy production data into local, CI or staging environments.
- Avoid logging diary text, cycle details, answers, tokens or credentials.
- Restrict dashboard and database access to the minimum required operators.
- Document backup retention and deletion limitations before launch.

This document is an engineering privacy baseline, not legal advice or a completed privacy compliance assessment.
