# Wanger Couples — Release Preflight Snapshot

**Audit date:** 31 December 2026  
**Target product URL:** `https://couples.wanger.uk`  
**Status:** Not approved for production deployment

This snapshot records the repository and connected Supabase checks performed for release preparation. It is an engineering record, not a legal or independent security certification.

## 1. Source-of-truth decision

- The GitHub default branch `main` still contains the older Mini App implementation and must not be used as the release artifact.
- The integrated Phase 0–6 implementation is on `phase-6-integration`, currently represented by commit `bf2342052af35b526510b5325ca29c4d1e8b0019` and Draft integration PR #10.
- Both CI events checked for that integration commit completed successfully: push run 307 and pull-request run 308. These results cover the integration commit before the release-preflight changes in this branch; this branch must receive its own CI result.
- The release-preflight branch `release/preflight-wanger-com-v2` is based on the latest integrated commit and is proposed through Draft PR #13. CI run 312 passed all three jobs on implementation head `dd49722f1247f148f45dda6a01a7ab72c693a180`: Python/static preflight/Docker/frontend checks, PostgreSQL migration/RLS tests, and Telegram HMAC/Edge Function checks. A later documentation-only commit records that result; rerun CI on the latest PR head before merge. Review and merge PR #13 into `phase-6-integration` before the integration PR is considered current.

## 2. Frontend configuration correction

The integrated Mini App previously embedded a Supabase project URL and publishable key directly in `web/index.html`. The project reference was not among the Supabase projects visible in the connected Wanger account, and inspection permission for that reference was unavailable.

This branch replaces the hard-coded values with a generated `web/config.js`:

- Build command: `node scripts/build_web_config.mjs`
- Required public build variables: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`
- Accepted key formats: Supabase `sb_publishable_` or legacy `anon`
- Service-role JWTs and Supabase secret keys are rejected.
- The generated file is git-ignored and must not be committed.
- Preview/Staging and Production must use separate Supabase project values.

The frontend now displays a configuration error instead of attempting authentication if the generated configuration is missing.

## 3. Connected Supabase project compatibility

The connected Supabase project named `wanger_couples` is active, but its currently deployed schema does not match the integrated Phase 0–6 frontend adapter:

- The live project exposes legacy tables such as `members`, `docs`, `invites` and `link_codes`.
- The integrated frontend expects the newer authenticated schema, including `profiles`, `diary_entries`, `mood_updates` and related Phase 0–6 objects.
- The live project has 11 migration-history entries from the older schema line.
- No production data was queried and no database writes or migrations were performed during this audit.

**Release rule:** Do not point the integrated frontend or bot at this project until the complete migration chain has been applied and verified on a disposable Supabase project, and the target project's schema, grants, RLS policies, Auth hook, Edge Functions and Storage policies have been checked. Decide explicitly whether the connected `wanger_couples` project is to be upgraded or retained as a legacy/test project. Do not mix the old schema and new app code.

The old project's security advisor also reports 39 publicly executable `SECURITY DEFINER` functions and 20 RLS-enabled tables without policies. These findings require function-by-function review: a callable function may intentionally verify Telegram `initData`, while a table with RLS and no policies is normally default-deny. Do not bulk-revoke functions or add broad policies without inspecting their implementation and testing the intended access model.

## 4. Domain and hosting target

- Primary Wanger domain: `https://wanger.uk`
- Wanger Couples product URL: `https://couples.wanger.uk`
- Bot `APP_URL`: `https://couples.wanger.uk`
- Edge Function `ALLOWED_ORIGIN`: exact origin `https://couples.wanger.uk`
- Cloudflare Pages build output: `web`
- Cloudflare Pages build command: `node scripts/build_web_config.mjs`

The domain, Pages project, DNS, TLS, Telegram menu URL and Edge Function secrets have not been configured or verified by this work. Configure the custom domain through Cloudflare Pages after the correct Pages project exists; do not guess DNS targets.

## 5. Remaining hard release gates

- [ ] Change the GitHub repository from Public to Private before exposing real product code or accepting real users.
- [ ] Enable branch protection/rulesets on `main`: require CI, block force-push and block branch deletion.
- [ ] Review and merge the dependency-ordered Phase 0–6 integration PR chain only after all external acceptance gates pass.
- [ ] Create or designate a dedicated disposable Supabase Staging project; apply the full migration chain in timestamp order.
- [ ] Verify Telegram HMAC authentication, Supabase Auth custom access-token hook, session lifetime and two-account sign-in.
- [ ] Verify two-user RLS boundaries for private diary entries, mood/cycle consent, invitations, separation, export and account deletion.
- [ ] Verify private Storage access and deletion behavior.
- [ ] Verify daily-question scheduling and notification delivery, including quiet hours, retry, stale leases and dead-letter handling.
- [ ] Configure Cloudflare Pages Preview/Staging and Production with separate public Supabase build variables.
- [ ] Attach `couples.wanger.com`, verify TLS and exact origin handling, and update Telegram's Mini App URL.
- [ ] Configure bot and Edge Function secrets in trusted provider secret stores; never put service-role keys in browser variables or Git.
- [ ] Record provider backup retention, complete a provider-generated backup restore rehearsal on disposable infrastructure, and verify Auth/Storage recovery.
- [ ] Configure live alerts, run a rollback drill, perform staging load tests and complete a small opt-in pilot.
- [ ] Record explicit owner approval before production deployment.

## 6. Changes made in this branch

- Replaced hard-coded frontend Supabase settings with generated build-time configuration.
- Added validation tests for HTTPS project URLs and publishable/legacy-anon key formats, including rejection of service-role and secret keys.
- Added CI coverage for the configuration generator.
- Strengthened static release preflight to require generated configuration and reject hard-coded frontend project settings.
- Set the bot example's production `APP_URL` to `https://couples.wanger.uk`.
- Documented `wanger.uk` as the primary Wanger domain and `couples.wanger.uk` as the Wanger Couples product subdomain.
- Documented Cloudflare Pages configuration and exact production origin requirements.

No production deployment, DNS mutation, Telegram bot change, Supabase migration or live data mutation was performed.
