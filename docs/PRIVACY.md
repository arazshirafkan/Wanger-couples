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
- Daily question prompts and answers.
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
- Couple events are shared with active members of that couple.
- Consent must be checked at read time, not only when data is written.
- Leaving a couple revokes active sharing consents and unused invitations.
- Account deletion must remove private data and appropriately anonymize shared records according to the implemented database policy.
- Service-role access is restricted to trusted server-side code.

## User-facing work still required

- A clear consent-management screen showing each data category and current state.
- Plain-language explanation of what the partner can see.
- Easy revocation controls.
- Data export and account deletion flows.
- Retention and deletion policy for notifications, authentication metadata, backups and logs.
- Clear explanation of derived cycle estimates and their limitations.

## Operational restrictions

- Use synthetic test data.
- Do not copy production data into local, CI or staging environments.
- Avoid logging diary text, cycle details, answers, tokens or credentials.
- Restrict dashboard and database access to the minimum required operators.
- Document backup retention and deletion limitations before launch.

This document is an engineering privacy baseline, not legal advice or a completed privacy compliance assessment.
