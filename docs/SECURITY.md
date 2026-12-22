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
- Browser data access uses the authenticated Supabase session and RLS; no service-role credential is shipped to the Mini App.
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
- Service-role-only operational retention function applies bounded cleanup windows; GitHub Actions invokes it daily from `main` once the required repository secrets are configured.
- Application session registry and a 12-hour session lifetime hook.
- Server-side bot configuration and non-root bot container.
- Phase 5 notification claims use per-claim lease tokens; completion/defer operations require the matching current lease token.
- Notification delivery rechecks current membership, question enablement, answer state and notification preferences before sending.
- Health endpoints expose process status only and do not return credentials or user data.

These are code-level controls only. They do not replace deployment verification, threat modeling or independent security review.

## Important unverified items

1. Run the complete Telegram Mini App authentication flow against a disposable Supabase project and disposable Telegram test accounts.
2. Verify deployed Edge Function variables and exact allowed origin.
3. Verify the Supabase Auth custom access-token hook is enabled and its role/permissions match the deployed project.
4. Verify table grants, RLS policies, security-definer function ownership and search paths on the target PostgreSQL/Supabase version.
5. Test invitation creation/join/leave races with concurrent database sessions.
6. Deploy the Phase 2 migration and `delete-account` Edge Function to disposable Supabase; verify exact `ALLOWED_ORIGIN`, `PROJECT_URL` and `SERVICE_ROLE_KEY` secrets.
7. Run real authenticated two-account tests for consent history, invitation revocation, leaving, photo access after separation, export and account deletion.
8. Configure a trusted daily invocation of `purge_expired_operational_data()` and record actual backup/platform-log retention in provider dashboards.
9. Run browser E2E, bot-handler and notification-worker integration tests; configure operational alerting.
10. Review abuse controls, logs and personal-data retention before any real-user pilot.

## Secret configuration

The bot runtime uses `BOT_TOKEN`, `APP_URL`, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`.

The Edge Functions use `BOT_TOKEN`, `ALLOWED_ORIGIN`, `PROJECT_URL` and `SERVICE_ROLE_KEY` as applicable. These are separate runtime configurations. Do not assume similarly named variables are automatically mapped. Configure each in its own trusted runtime and verify the deployed names. Never commit actual values.

GitHub Actions workflows use `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` repository secrets. Restrict who can edit workflows and access environments/secrets.

## Hard release blockers

- The repository is currently public; privacy and exposure review is incomplete. Change visibility to private before real product code or operational details are exposed further.
- No repository rulesets were returned by GitHub. Branch-protection status must be verified by the owner; require CI and block force-push/deletion on `main`.
- The dependency-ordered integration chain is 278 commits ahead of `main` at the currently verified integration head; it has not yet been merged.
- Latest integrated CI is green on head `7150b6a6d6dd30001214978d1cbf5d7c2163b268`: push run 304 and pull-request run 305 both passed all three jobs. This does not replace live acceptance.
- No verified end-to-end Telegram/Supabase sign-in or two-user acceptance.
- No verified staging deployment, provider backup/restore rehearsal, performance test or live alert configuration.
- Phase 2 Storage/deletion, Phase 4 scheduler and Phase 5 notification delivery have not yet been verified in a real disposable Supabase/Telegram environment.

## Required release policy

- All work through reviewed pull requests.
- Require CI before merge.
- Protect `main`; disallow force-push and deletion.
- Keep production secrets in trusted hosting/provider secret stores.
- Apply migrations only after disposable-environment CI and explicit review.
- Use synthetic accounts and data for testing.
- Revoke sessions and sharing grants when account/couple lifecycle events require it.
- Do not enable a real-user pilot until all release gates are evidenced and the owner explicitly approves it.

## Phase 6 release-readiness boundary

- `scripts/release_preflight.py` checks required files and scans browser assets for recognizable service-key/JWT-shaped credentials. Use `--check-env` only in a trusted runtime; it validates required variables without printing values.
- CI runs static preflight, health-server tests, shell validation and Docker build.
- `docs/OPERATIONS.md` defines monitoring signals, incident containment, rollback, restore and opt-in pilot policy.
- Static pattern scans cannot prove a repository contains no secret. Keep provider secret scanning/push protection enabled where available and rotate any credential that may have been committed.
