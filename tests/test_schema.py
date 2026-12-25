from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from conftest import init_data

A, B, C = init_data(1, "علی + رضا"), init_data(2, "Sara"), init_data(3, "Eve")


def fails(message, f, *a, **k):
    with pytest.raises(psycopg.Error) as e:
        f(*a, **k)
    assert message in str(e.value)


def put(rpc, who, coll, id, **data):
    return rpc("app_put", p_init=who, p_coll=coll, p_id=str(id), p_data=data)


def docs(rpc, who, since=0):
    r = rpc("app_load", p_init=who, p_since=since)
    return {(d["coll"], d["id"]): d for d in r["docs"]}


def pair(rpc):
    code = rpc("bot_start", p_tg=1, p_name="Ali")["invite"]
    r = rpc("bot_start", p_tg=2, p_name="Sara", p_code=code)
    assert r["status"] == "joined" and r["partner"] == 1
    return code


def test_identity_is_verified(rpc, url):
    r = rpc("app_load", p_init=A)
    assert r["me"] == "1" and r["bot"] == "us_bot" and r["partner"] is None
    with psycopg.connect(url) as c:
        assert c.execute("select name from members").fetchone()[0] == "علی + رضا"
    fails("bad_auth", rpc, "app_load", p_init=init_data(1, token="9:OTHER"))
    fails("bad_auth", rpc, "app_load", p_init=A.replace("id%22%3A%201", "id%22%3A%202"))
    for bad in ("", None, "hash=", "user=%7B%7D&hash=x", "%ff=%ff&hash=1"):
        fails("bad_auth", rpc, "app_load", p_init=bad)
    fails("expired", rpc, "app_load", p_init=init_data(1, age=90000))


def test_public_role_reaches_nothing_else(rpc, url):
    for t in ("docs", "members", "invites", "outbox", "answers", "questions_sent", "app_config"):
        with psycopg.connect(url) as c, pytest.raises(psycopg.errors.InsufficientPrivilege):
            c.execute("set role anon")
            c.execute(f"select * from {t}")
    fails("permission denied", rpc, "bot_outbox", role="anon")
    fails("permission denied", rpc, "bot_start", role="anon", p_tg=9, p_name="x")


def test_pairing(rpc):
    put(rpc, B, "meta", "u2", name="Sara")          # filled in before joining
    put(rpc, B, "events", "e1", title="t")
    put(rpc, B, "meta", "couple", since="2020-01-01")
    put(rpc, A, "meta", "couple", since="2021-01-01")
    again = rpc("bot_start", p_tg=1, p_name="Ali")
    assert again["status"] == "ready"
    assert rpc("app_invite", p_init=A) == again["invite"]                    # /start again shows the same link
    assert rpc("bot_start", p_tg=1, p_name="Ali", p_code=again["invite"])["status"] == "self"
    code = pair(rpc)
    d = docs(rpc, A)
    assert ("meta", "u2") in d and ("events", "e1") in d and d["meta", "couple"]["data"]["since"] == "2021-01-01"
    assert rpc("app_load", p_init=A)["partner"] == {"id": "2", "name": "Sara"}
    assert rpc("bot_start", p_tg=3, p_name="Eve", p_code=code)["status"] == "invalid"   # single use
    assert docs(rpc, C) == {}
    assert rpc("bot_start", p_tg=1, p_name="Ali", p_code="zzz")["status"] == "paired"
    fails("already_paired", rpc, "app_invite", p_init=A)


def test_two_people_cannot_both_take_one_invite(rpc):
    code = rpc("bot_start", p_tg=1, p_name="Ali")["invite"]
    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(lambda i: rpc("bot_start", p_tg=i, p_name="x", p_code=code)["status"], range(10, 18)))
    assert got.count("joined") == 1


def test_write_rules(rpc):
    pair(rpc)
    for coll, id in (("status", 1), ("cycle", 1), ("miss", 1), ("note", 1), ("meta", "u1"), ("evil", "x"), ("events", "a b"), ("streak", "x")):
        fails("forbidden", put, rpc, B, coll, id, x=1)
    put(rpc, A, "diary", "d1", title="t")
    fails("forbidden", put, rpc, B, "diary", "d1", title="hacked")
    fails("forbidden", rpc, "app_delete", p_init=B, p_coll="diary", p_id="d1")
    fails("too_large", put, rpc, A, "note", 1, text="x" * 30000)
    put(rpc, A, "events", "e", title="shared")
    put(rpc, B, "events", "e", title="edited by partner")


def test_private_cycle_never_leaves_the_server(rpc):
    pair(rpc)
    put(rpc, B, "cycle", 2, start="2026-01-01", len=28, share=True)
    assert ("cycle", "2") in docs(rpc, A)
    t = rpc("app_load", p_init=A)["now"]
    put(rpc, B, "cycle", 2, start="2026-01-01", len=28, share=False)
    assert ("cycle", "2") not in docs(rpc, A) and ("cycle", "2") in docs(rpc, B)
    d = docs(rpc, A, t)["cycle", "2"]
    assert d["del"] and d["data"] == {}
    assert not [r for r in rpc("bot_reminders", p_day="2026-01-01") if r["coll"] == "cycle"]


def test_incremental_sync_and_snaps(rpc):
    pair(rpc)
    img = "data:image/jpeg;base64,/9j/"
    put(rpc, A, "snap", "s0", img=img, thumb="t", ts=1)
    d = docs(rpc, B)["snap", "s0"]
    assert "img" not in d["data"] and rpc("app_snap", p_init=B, p_id="s0") == img
    assert rpc("app_snap", p_init=C, p_id="s0") is None
    rpc("app_delete", p_init=A, p_coll="snap", p_id="s0")
    assert ("snap", "s0") not in docs(rpc, B) and docs(rpc, B, rpc("app_load", p_init=B)["now"])["snap", "s0"]["del"]
    for i in range(1, 33):
        put(rpc, A, "snap", f"s{i}", img=img, ts=i)
    left = [k for k in docs(rpc, B) if k[0] == "snap"]
    assert len(left) == 30 and ("snap", "s1") not in left


def test_outbox(rpc):
    put(rpc, A, "status", 1, emoji="😍", label="loved")
    assert rpc("bot_outbox") == []       # nobody to tell yet
    pair(rpc)
    for label in ("sad", "happy"):
        put(rpc, A, "status", 1, emoji="x", label=label)
    for i in (1, 2):
        put(rpc, A, "miss", 1, count=i)  # the second one within five minutes stays quiet
    put(rpc, A, "events", "bday_1", title="")
    rows = rpc("bot_outbox")
    assert [(r["kind"], r["tg_id"]) for r in rows] == [("status", 2), ("miss", 2)] and rows[0]["data"]["label"] == "happy"
    assert len(rpc("bot_outbox")) == 2   # stays until acknowledged
    for r in rows:
        rpc("bot_ack", p_id=r["id"])
    assert rpc("bot_outbox") == []


def test_question_and_answers(rpc):
    assert rpc("bot_question", p_day="2026-01-01", p_q="q") == []
    pair(rpc)
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "none"
    assert len(rpc("bot_question", p_day="2026-01-01", p_q="q")) == 2
    assert rpc("bot_question", p_day="2026-01-01", p_q="q") == []
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "saved"
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "dup"
    r = rpc("bot_answer", p_tg=2, p_text="b", p_since="2026-01-01")
    assert r["status"] == "both" and {a["text"] for a in r["answers"]} == {"a", "b"}


def test_reminders_are_handed_out_once(rpc):
    pair(rpc)
    put(rpc, A, "events", "e", title="t", date="2026-01-01")
    assert len(rpc("bot_reminders", p_day="2026-01-01")) == 1
    assert rpc("bot_reminders", p_day="2026-01-01") is None
    assert len(rpc("bot_reminders", p_day="2026-01-02")) == 1


def test_leave_erases_own_data_only(rpc, url):
    pair(rpc)
    put(rpc, A, "diary", "d1", title="mine")
    put(rpc, A, "meta", "u1", name="Ali")
    put(rpc, A, "meta", "couple", since="2020-01-01")
    put(rpc, B, "diary", "d2", title="hers")
    rpc("app_leave", p_init=A)
    assert set(docs(rpc, B)) == {("diary", "d2"), ("meta", "couple")}
    assert docs(rpc, A) == {}
    assert rpc("app_load", p_init=B)["partner"] is None
    rpc("app_leave", p_init=B)
    with psycopg.connect(url) as c:
        assert c.execute("select count(*) from docs").fetchone()[0] == 0
