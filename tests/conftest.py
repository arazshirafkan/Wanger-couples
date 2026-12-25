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
        c.execute("""drop schema public cascade; create schema public; grant usage on schema public to public;
            create schema if not exists extensions; drop schema if exists auth cascade; create schema auth;
            create table auth.users(id uuid primary key, email text);
            create table auth.identities(user_id uuid references auth.users on delete cascade, provider text, identity_data jsonb)""")
        for _ in range(2):
            c.execute((ROOT / "supabase/schema.sql").read_text())
    os.environ["DATABASE_URL"] = u
    return u


@pytest.fixture
def rpc(url):
    """rpc(function, uid=…, **args): bot_* functions run as the service role, others as the signed-in uid or anonymously."""
    import psycopg
    from devserver import call
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("truncate docs, members, invites, link_codes, tg_pending, outbox, questions_sent, answers, app_config, departures, messages, push_subs, circles, circle_members, posts, hearts, reports, blocks, poll_votes, spicy_cards; delete from auth.users")

    def run(fn, role=None, uid=None, **a):
        if fn.startswith("app_") and uid:
            a.setdefault("p_init", "")
        return call(url, role or ("service_role" if fn.startswith("bot_") else "authenticated" if uid else "anon"), fn, a, uid)
    run("bot_setup", p_secret=SECRET, p_username="us_bot", p_community=True)
    return run


@pytest.fixture
def people(rpc, url):
    """Two Google accounts, not connected yet: [(uid, member id), …]"""
    from devserver import google_user
    ids = [google_user(url, f"{n}@example.com") for n in ("ali", "sara")]
    return [(u, rpc("app_load", uid=u)["me"]) for u in ids]


@pytest.fixture
def pair(rpc, people):
    """The same two, connected to each other and to Telegram users 1 and 2."""
    for tg, (uid, _) in enumerate(people, 1):
        assert rpc("bot_link", p_tg=tg, p_code=rpc("app_link", uid=uid)["code"], p_lang="en")["status"] == "ready"
    assert rpc("app_join", uid=people[1][0], p_code=rpc("app_invite", uid=people[0][0])) == "joined"
    return people
