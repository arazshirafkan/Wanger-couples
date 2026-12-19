Phase 1+2 (not yet applied anywhere, not yet run):
1. Create a SEPARATE test Supabase project. Run migrations/20261219000000_core.sql in the SQL editor.
2. Deploy functions/tg-auth with secrets BOT_TOKEN (and ALLOWED_ORIGIN = your Pages URL). config.toml sets verify_jwt=false for it.
3. Tests: on a throwaway plain Postgres run tests/mock_supabase.sql, then the migration, then tests/rls_test.sql.
Concurrency (two people joining at once) is NOT covered by these tests.
