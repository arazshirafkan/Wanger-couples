# Legacy Supabase Security Review — 2026-12-31

## Scope and safety

Read-only inspection of connected Supabase project `wanger_couples` (ref `tmwjxlfbdvgmikuusmwv`). No table data was queried, no SQL writes or migrations were run, no secrets were retrieved, and no project settings were changed. This is not a penetration test or certification.

The connected project is on the legacy schema line and is not a safe target for the integrated Phase 0–6 release until a deliberate migration and compatibility plan exists.

## Verified findings

- PostgreSQL 17.12; 20 public tables; 11 migration-history entries.
- All 20 public tables have RLS enabled and no policies. Direct `anon` / `authenticated` table access is default-deny. The legacy app uses `SECURITY DEFINER` RPCs, making their authorization checks the critical boundary.
- The advisor's 39 anonymous-executable public `SECURITY DEFINER` functions consist of 38 `app_*` RPCs and `rls_auto_enable()`.
- The 38 `app_*` RPCs call `private.me(p_init)` or `private.circle_me(p_init)`. The inspected path validates Telegram init-data HMAC using the configured `webapp_secret`, requires a Telegram user id, and rejects auth dates older than 24 hours. Empty init data falls back to a JWT subject and requires a Google identity before account creation.
- Bot RPCs are not executable by `anon`.
- `rls_auto_enable()` returns `event_trigger` and is attached as an event trigger. It is not an ordinary PostgREST RPC; its advisor warning is not proof of anonymous invocability.
- Advisor also reports one table without a primary key and ten unused indexes. These are integrity/performance review items, not demonstrated authorization bypasses.
- No Edge Functions are deployed in the connected legacy project.

## Risk assessment and actions

### High priority

1. **Telegram freshness/replay:** the inspected validator rejects timestamps older than 24 hours but does not reject materially future-dated `auth_date` values and has no replay/idempotency store for init-data payloads. Add a narrow future-skew bound and assess replay protection for state-changing operations. Preserve Telegram's documented validation algorithm and official test vectors.
2. **RPC authorization:** review every public `app_*` RPC and helper for ownership, membership, cross-couple isolation, input bounds, and rate limits. Do not revoke the whole `app_*` family; anonymous PostgREST execution is part of this legacy Telegram-auth design.
3. **Schema incompatibility:** live `answers` uses `couple text, day date, member bigint, text text`; the integrated migration expects `couple_id uuid, day date, user_id uuid, body text`. Do not apply the new migration chain to this project without a designed migration and verified backup/restore plan.

### Hygiene

4. Consider revoking ordinary role execution on `public.rls_auto_enable()` if compatible with the event-trigger ownership model, then verify the trigger still enables RLS on newly created public tables. This does not replace RPC review.
5. Investigate the no-primary-key table and unused indexes individually. Do not add keys or drop indexes blindly.
6. Keep RLS enabled. Do not add blanket policies to clear the advisor warning; that could expose private couple data.

## Zero-cost synthetic verification plan

Run against disposable local PostgreSQL/Supabase only, with synthetic accounts and fixtures:

- Reject missing, malformed, tampered, expired, and future-dated Telegram init data.
- Prove User A cannot read or mutate User B or another couple's records.
- Verify owner-only delete, export, invitation, unlink/unpair, and media operations reject another user's identifiers.
- Verify bot-only RPCs reject `anon` and `authenticated`.
- Verify direct table reads/writes remain denied to both client roles under RLS.
- Verify event-trigger RLS enforcement after any privilege cleanup.
- Test oversized input, invalid enums, duplicate parameters, malformed URL encoding, and concurrent invitation/join operations.
- Re-run CI and record exact commit SHA and run URL.

## Release decision

**Not approved for production.** Do not connect this legacy project to the integrated Phase 0–6 frontend or bot. No live remediation should occur until the legacy access model, a verified backup/restore path, and a disposable test target are established. Successful CI for the integrated release branch validates its own migrations/tests, not this legacy production database.
