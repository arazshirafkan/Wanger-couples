import hashlib
import hmac
import json
import os
import sys
import time
import urllib.parse
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "bot"), str(ROOT / "tests")]
TOKEN = "123:TEST"
SECRET = hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).hexdigest()


def init_data(tg_id, name="Ali", age=0, token=TOKEN, **extra):
    """initData signed the way Telegram signs it."""
    f = {"auth_date": str(int(time.time()) - age), "query_id": "AAF+x/y=", "signature": "ab-_",
         "user": json.dumps({"id": tg_id, "first_name": name, "language_code": "fa"}, ensure_ascii=False), **extra}
    check = "\n".join(f"{k}={v}" for k, v in sorted(f.items()))
    key = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    f["hash"] = hmac.new(key, check.encode(), hashlib.sha256).hexdigest()
    return urllib.parse.urlencode(f, quote_via=urllib.parse.quote)


@pytest.fixture(scope="session")
def url():
    """A throwaway database: its tables are dropped first."""
    u = os.getenv("TEST_DATABASE_URL")
    if not u:
        pytest.skip("TEST_DATABASE_URL is not set")
    import psycopg
    with psycopg.connect(u, autocommit=True) as c:
        for r in ("anon", "authenticated", "service_role"):
            c.execute(f"do $$ begin create role {r}; exception when duplicate_object then null; end $$")
        c.execute("drop schema public cascade; create schema public; grant usage on schema public to public;"
                  "create schema if not exists extensions")
        # the original version of the schema, to prove that the upgrade works
        c.execute("""create table docs(couple text not null, coll text not null, id text not null, data jsonb not null default '{}',
            updated_at timestamptz not null default now(), primary key(couple, coll, id));
            create table members(tg_id bigint primary key, couple text not null, name text);
            alter table docs enable row level security; grant all on docs, members to anon;
            create policy couple_only on docs for all using (true)""")
        for _ in range(2):
            c.execute((ROOT / "supabase/schema.sql").read_text())
    os.environ["DATABASE_URL"] = u
    return u


@pytest.fixture
def rpc(url):
    import psycopg
    from devserver import call
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("truncate docs, members, invites, outbox, questions_sent, answers, app_config")
    call(url, "service_role", "bot_setup", {"p_secret": SECRET, "p_username": "us_bot"})
    return lambda fn, role=None, **a: call(url, role or ("service_role" if fn.startswith("bot_") else "anon"), fn, a)
