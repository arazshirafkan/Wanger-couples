# Security Model and Release Gates

## Current implemented controls

- Telegram WebApp `initData` HMAC verification.
- Maximum age check for Telegram launch data.
- Request origin, method, content type and body-size checks in `tg-auth`.
- Duplicate-field rejection and safe hash comparison.
- Database-backed Telegram authentication rate limiting.
- SHA-256 storage of launch replay identifiers rather than raw `initData`.
- Admin-controlled Telegram identity binding in Supabase `app_metadata`.
- RLS-enabled application tables and restrictive default grants in the core migration.
- Consent-gated partner views for sensitive data.
- Phase 1 browser data access uses the authenticated Supabase session and RLS; no service-role credential is shipped to the Mini App.
- Mood sharing is opt-in; diary entries distinguish private from shared; raw cycle records remain owner-only and partner access returns an estimated phase only after consent.
- Couple context exposes only the partner's display name and nickname through a membership-scoped security-definer RPC.
- Relationship start date updates are checked against active couple membership.
- Couple-size and invitation lifecycle constraints in database functions.
- Authenticated lifecycle RPCs let a user inspect their own invitations, revoke an unused invitation, and leave only their own active couple.
- Consent changes are append-only in a per-user history table; no-op requests do not create misleading audit events.
- Join/leave transitions are recorded as per-user relationship events, including later re-joins; data export preserves this history.
- Data export is a security-invoker RPC and does not expose invitation token hashes.
- Private profile-photo Storage bucket with owner-only writes and active-partner authenticated reads.
- Authenticated Storage downloads are used instead of long-lived signed URLs.
- Account deletion Edge Function requires a valid Supabase JWT and exact allowed Origin; the service-role credential stays server-side.
- Account deletion removes profile-photo objects, revokes couple sharing/invitations, then deletes the Auth user; DB cascades purge private data and anonymise shared diary authors.
- Account deletion also removes authentication session, Telegram replay and rate-limit metadata.
- Service-role-only operational retention function applies bounded cleanup windows; a GitHub Actions workflow invokes it daily from `main` once the required repository secrets are configured.
- Application session registry and a 12-hour session lifetime hook.
- Server-side bot configuration and non-root bot container.

These controls are code-level evidence only. They do not replace deployment verification, threat modeling or independent security review.

## Important unverified items

1. Run the complete Telegram Mini App authentication flow against a disposable Supabase project and real Telegram test accounts.
2. Verify the deployed Edge Function environment variables and exact allowed origin.
3. Verify the Supabase Auth custom access-token hook is enabled and its role/permissions match the deployed project.
4. Verify all table grants, RLS policies, security-definer function ownership and search paths on the target PostgreSQL/Supabase version.
5. Test invitation creation/join/leave races with concurrent database sessions.
6. Deploy the Phase 2 migration and `delete-account` Edge Function to a disposable Supabase project; verify exact `ALLOWED_ORIGIN`, `PROJECT_URL` and `SERVICE_ROLE_KEY` secrets.
7. Run real authenticated two-account tests for consent history, invitation revocation, leaving, photo access after separation, export and account deletion.
8. Configure a trusted daily invocation of `purge_expired_operational_data()` and set actual backup/platform-log retention in provider dashboards.
9. Add browser E2E, bot handler tests, dependency/security scanning and operational alerting.
10. Review abuse controls, logs and personal-data retention before any real-user pilot.

## Secret configuration: naming must be reconciled

The checked-in bot sample uses:

- `BOT_TOKEN`
- `APP_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`

The Edge Function code reads:

- `BOT_TOKEN`
- `ALLOWED_ORIGIN`
- `PROJECT_URL`
- `SERVICE_ROLE_KEY`

These are separate runtime configurations. Do not assume similarly named variables are automatically mapped. Configure each in its own trusted runtime and verify the deployed names. Never commit actual values.

## Hard release blockers

- Repository visibility and exposure review not complete.
- Main branch has no enforced branch protection/ruleset.
- 65-commit integration branch has not been reviewed and merged through a pull request.
- No verified end-to-end Telegram/Supabase sign-in.
- No verified production deployment or backup/restore rehearsal.
- No browser E2E or two-user acceptance run.
- Phase 2 Edge Function, Storage bucket, scheduler and backup-retention settings have not yet been verified in a real Supabase project.

## Required release policy

- All work through pull requests.
- Require CI before merge.
- Protect `main`; disallow force-push and deletion.
- Keep production secrets in the hosting provider's secret store.
- Apply migrations only after disposable-environment CI and explicit review.
- Use synthetic accounts/data for testing.
- Revoke sessions and sharing grants when account/couple lifecycle events require it.


## Phase 6 release-readiness review

Implemented as tooling/documentation, but real-environment execution remains a release gate:

- Bot liveness/readiness endpoints expose process status only.
- `scripts/release_preflight.py` checks required files and scans browser assets for recognizable service-key/JWT-shaped credentials. Use `--check-env` only in a trusted runtime; it validates required variables and HTTPS URLs without printing values.
- CI runs static preflight and health-server unit tests.
- `docs/OPERATIONS.md` defines monitoring signals, incident containment, rollback and opt-in pilot policy.
- Dependency audit, real browser E2E, external security review, secret-provider configuration and two-user Telegram/Supabase tests remain required.

Static pattern scans cannot prove a repository contains no secret. Keep provider secret scanning/push protection enabled where available and rotate any credential that may have been committed.
