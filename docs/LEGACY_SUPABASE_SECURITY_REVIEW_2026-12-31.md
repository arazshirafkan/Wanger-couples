# Legacy Supabase Security Review — 2026-12-31

## Scope and safety

Read-only inspection of the connected Supabase project `wanger_couples` (project ref `tmwjxlfbdvgmikuusmwv`) on 2026-12-31. No table data was queried, no SQL writes or migrations were run, no secrets were retrieved, and no project settings were changed. This is a code/configuration review, not a penetration test or security certification.

This project is the legacy schema line. It is not the target database for the integrated Phase 0–6 release branch until a deliberate migration and compatibility plan exists.

## Verified live findings

- PostgreSQL 17.12; 20 public tables; 11 migration-history entries.
- All 20 public tables have RLS enabled and no policies. For ordinary `anon` / `authenticated` direct table access, this is default-deny, not an automatic data leak. The legacy application accesses data through carefully scoped `SECURITY DEFINER` RPCs, so those RPCs are the critical authorization boundary and need individual review.
- The advisor reports 39 public `SECURITY DEFINER` functions executable by `anon`.
- Function inventory resolves that count into 38 `app_*` RPCs plus `rls_auto_enable()`.
- The 38 `app_*` RPCs call `private.me(p_init)` or `private.circle_me(p_init)`. The inspected `private.me` path calls `private.tg_user` when Telegram init data is supplied, and the inspected `private.tg_user` validates an HMAC against the configured `webapp_secret`, requires a user id, and rejects auth dates older than 24 hours. Empty init data falls back to a JWT subject and requires a Google identity before creating an account.
- Bot RPCs are not executable by `anon`; the inspected grants show those functions are not directly exposed to anonymous clients.
- `rls_auto_enable()` is an event-trigger function (return type `event_trigger`) and is attached as an event trigger. It is not an ordinary RPC callable through PostgREST. The advisor warning is therefore a classification/noise issue for this function, not evidence that an anonymous caller can invoke the event trigger.
- The advisor also reports one table without a primary key and ten unused indexes. These are integrity/performance cleanup items, not demonstrated authorization bypasses.
- The project currently has no deployed Edge Functions.

## Risk assessment

### High-priority review before any production use

1. **Telegram init-data freshness and replay.** The current validator rejects timestamps older than 24 hours but the inspected code does not reject timestamps materially in the future and does not maintain a replay/idempotency record for an init-data payload. Add a narrow future-clock-skew bound and assess replay protection for state-changing operations. Preserve compatibility with Telegram's documented validation scheme and test official vectors.
2. **RPC authorization coverage.** The 38 public application RPCs intentionally accept anonymous PostgREST execution because the application authenticates Telegram init data inside the database. Review every RPC and every helper it calls for membership checks, ownership checks, input bounds, rate limits, and cross-couple isolation. Do not revoke the whole `app_*` family: doing so would break the legacy Mini App authentication model.
3. **Legacy/new schema separation.** The live `answers` table has legacy columns `couple text, day date, member bigint, text text`; the integrated migration expects `couple_id uuid, day date, user_id uuid, body text`. Applying the new migration chain to this project is not safe without a designed migration/backup/restore path.

### Lower-priority hygiene

4. Revoke ordinary role execution on the event-trigger function `public.rls_auto_enable()` if supported by the project's ownership/deployment model, then verify the event trigger still enables RLS for newly created public tables. Do not treat this as a substitute for RPC review.
5. Investigate the no-primary-key table and unused indexes individually. Do not add arbitrary primary keys or drop indexes without checking dependencies and query plans.
6. Keep RLS enabled. Do not add blanket policies to clear the advisor warning: empty policy sets are default-deny and broad policies could expose private couple data.

## Required zero-cost verification plan

Run only against a disposable local PostgreSQL/Supabase environment with synthetic accounts and fixtures:

- Verify every public `app_*` function rejects missing, malformed, tampered, expired, and future-dated Telegram init data.
- Verify a valid User A token cannot read or mutate User B or another couple's records.
- Verify owner-only operations (delete, export, invitation, unlink/unpair, media retrieval) reject another user's identifiers.
- Verify bot-only RPCs reject `anon` and `authenticated` roles.
- Verify ordinary direct table reads/writes remain denied under RLS for both client roles.
- Verify the event trigger continues enabling RLS after any privilege cleanup.
- Add adversarial boundary tests for oversized strings/JSON, invalid enum values, duplicate parameters, malformed URL encoding, and concurrent invitation/join operations.
- Re-run the complete CI suite and record the exact commit SHA and run URL.

## Release decision

**Not approved for production.** The legacy project must not be connected to the integrated Phase 0–6 frontend or bot. No live remediation should be applied until the legacy application's supported access model, a verified backup/restore path, and a disposable test target are established. The integrated release branch's successful CI run is useful evidence for its own migrations and tests, but it does not validate this legacy production database.
