from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from conftest import init_data
from devserver import google_user

IMG = "data:image/jpeg;base64,/9j/"


def fails(message, f, *a, **k):
    with pytest.raises(psycopg.Error) as e:
        f(*a, **k)
    assert message in str(e.value)


def put(rpc, uid, coll, id, **data):
    return rpc("app_put", uid=uid, p_coll=coll, p_id=str(id), p_data=data)


def docs(rpc, uid, since=0):
    return {(d["coll"], d["id"]): d for d in rpc("app_load", uid=uid, p_since=since)["docs"]}


def test_only_google_makes_an_account(rpc, url):
    r = rpc("app_load", uid=google_user(url, "ali@example.com"))
    assert r["name"] == "Ali" and r["email"] == "ali@example.com" and r["partner"] is None and r["telegram"] is False
    fails("google_required", rpc, "app_load", p_init="")
    fails("google_required", rpc, "app_load", p_init=None)
    fails("google_required", rpc, "app_load", uid=google_user(url, "password@example.com", provider="email"))
    fails("google_required", rpc, "app_load", p_init=init_data(1))      # a Telegram user without a Google account


def test_telegram_identity_is_verified(rpc, pair):
    assert rpc("app_load", p_init=init_data(1, "علی + رضا"))["me"] == pair[0][1]
    fails("bad_auth", rpc, "app_load", p_init=init_data(1, token="9:OTHER"))
    fails("bad_auth", rpc, "app_load", p_init=init_data(3).replace("id%22%3A%203", "id%22%3A%201"))
    for bad in ("hash=", "user=%7B%7D&hash=x", "%ff=%ff&hash=1"):
        fails("bad_auth", rpc, "app_load", p_init=bad)
        fails("bad_auth", rpc, "app_load", uid=pair[0][0], p_init=bad)
    fails("expired", rpc, "app_load", p_init=init_data(1, age=90000))


def test_public_roles_reach_nothing_else(rpc, url, people):
    tables = "docs members invites link_codes tg_pending outbox answers questions_sent app_config departures".split()
    with psycopg.connect(url) as c:
        assert {r[0] for r in c.execute("select tablename from pg_tables where schemaname = 'public'")} == set(tables)
    for role in ("anon", "authenticated"):
        for t in tables:
            with psycopg.connect(url) as c, pytest.raises(psycopg.errors.InsufficientPrivilege):
                c.execute(f"set role {role}")
                c.execute(f"select * from {t}")
        fails("permission denied", rpc, "bot_outbox", role=role)
        fails("permission denied", rpc, "bot_link", role=role, p_tg=9, p_code="x")


def test_linking_telegram(rpc, people):
    (a, a_id), (b, b_id) = people
    assert rpc("bot_start", p_tg=1) == {"status": "login"}
    code = rpc("app_link", uid=a)["code"]
    assert len("g_" + code) <= 64                                          # Telegram's limit for start parameters and buttons
    assert rpc("bot_link_info", p_code=code) == "al•••@example.com"
    assert rpc("bot_link", p_tg=1, p_code=code)["name"] == "Ali"
    assert rpc("bot_link", p_tg=9, p_code=code)["status"] == "expired" and rpc("bot_link_info", p_code=code) is None
    assert rpc("app_load", p_init=init_data(1))["me"] == a_id
    # the same Telegram moves to another account; the first one loses it
    rpc("bot_link", p_tg=1, p_code=rpc("app_link", uid=b)["code"])
    assert rpc("app_load", p_init=init_data(1))["me"] == b_id and rpc("app_load", uid=a)["telegram"] is False
    rpc("app_unlink", p_init=init_data(1))
    fails("google_required", rpc, "app_load", p_init=init_data(1))
    assert rpc("app_load", uid=b)["me"] == b_id


def test_invite_opened_before_signing_in(rpc, people):
    a, b = people[0][0], people[1][0]
    assert rpc("bot_start", p_tg=2, p_code=rpc("app_invite", uid=a)) == {"status": "login"}
    r = rpc("bot_link", p_tg=2, p_code=rpc("app_link", uid=b)["code"], p_lang="de")
    assert r["status"] == "joined" and r["partner_name"] == "Ali" and r["lang"] == "de"
    assert rpc("app_load", uid=a)["partner"] == {"id": people[1][1], "name": "Sara"}


def test_pairing(rpc, url, people):
    (a, a_id), (b, b_id) = people
    c = google_user(url, "eve@example.com")
    put(rpc, b, "meta", "u" + b_id, name="Sahar")          # filled in before joining
    put(rpc, b, "events", "e1", title="t")
    put(rpc, b, "meta", "couple", since="2020-01-01")
    put(rpc, a, "meta", "couple", since="2021-01-01")
    code = rpc("app_invite", uid=a)
    assert rpc("app_invite", uid=a) == code and rpc("app_join", uid=a, p_code=code) == "self"
    assert rpc("app_join", uid=b, p_code="nope") == "invalid"
    assert rpc("app_join", uid=b, p_code=f" {code.lower()} ") == "joined"
    d = docs(rpc, a)
    assert ("meta", "u" + b_id) in d and ("events", "e1") in d and d["meta", "couple"]["data"]["since"] == "2021-01-01"
    assert rpc("app_load", uid=a)["partner"] == {"id": b_id, "name": "Sahar"}
    assert rpc("app_join", uid=c, p_code=code) == "invalid" and docs(rpc, c) == {}     # single use
    assert rpc("app_join", uid=a, p_code="zzz") == "paired"
    fails("already_paired", rpc, "app_invite", uid=a)


def test_two_people_cannot_both_take_one_invite(rpc, url, people):
    code = rpc("app_invite", uid=people[0][0])
    ids = [google_user(url, f"x{i}@example.com") for i in range(8)]
    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(lambda u: rpc("app_join", uid=u, p_code=code), ids))
    assert got.count("joined") == 1


def test_write_rules(rpc, pair):
    (a, me), (b, _) = pair
    for coll, id in (("status", me), ("cycle", me), ("miss", me), ("note", me), ("meta", "u" + me), ("evil", "x"), ("events", "a b"), ("streak", "x")):
        fails("forbidden", put, rpc, b, coll, id, x=1)
    put(rpc, a, "diary", "d1", title="t")
    fails("forbidden", put, rpc, b, "diary", "d1", title="hacked")
    fails("forbidden", rpc, "app_delete", uid=b, p_coll="diary", p_id="d1")
    fails("too_large", put, rpc, a, "note", me, text="x" * 30000)
    put(rpc, a, "events", "e", title="shared")
    put(rpc, b, "events", "e", title="edited by partner")


def test_private_cycle_never_leaves_the_server(rpc, pair):
    (a, _), (b, b_id) = pair
    k = ("cycle", b_id)
    put(rpc, b, *k, start="2026-01-01", len=28, share=True)
    assert k in docs(rpc, a)
    t = rpc("app_load", uid=a)["now"]
    put(rpc, b, *k, start="2026-01-01", len=28, share=False)
    assert k not in docs(rpc, a) and k in docs(rpc, b)
    d = docs(rpc, a, t)[k]
    assert d["del"] and d["data"] == {}
    assert not [r for r in rpc("bot_reminders", p_day="2026-01-01") if r["coll"] == "cycle"]


def test_surprise_events(rpc, pair):
    (a, _), (b, _) = pair
    t = rpc("app_load", uid=b)["now"]
    put(rpc, a, "events", "s", title="Party", date="2026-01-01", surprise=True)
    assert ("events", "s") in docs(rpc, a) and ("events", "s") not in docs(rpc, b)
    assert docs(rpc, b, t)["events", "s"]["data"] == {} and rpc("bot_outbox") == []
    fails("forbidden", put, rpc, b, "events", "s", title="found it")
    assert [r["tg_id"] for r in rpc("bot_reminders", p_day="2026-01-01")] == [1]
    put(rpc, a, "events", "s", title="Party", date="2026-01-01")         # revealed
    assert ("events", "s") in docs(rpc, b) and [r["kind"] for r in rpc("bot_outbox")] == ["events"]


def test_snaps_and_sync(rpc, url, pair):
    a, b = pair[0][0], pair[1][0]
    eve = google_user(url, "eve@example.com")
    put(rpc, a, "snap", "s0", img=IMG, thumb="t", ts=1)
    assert "img" not in docs(rpc, b)["snap", "s0"]["data"]
    assert rpc("app_image", uid=b, p_coll="snap", p_id="s0") == IMG and rpc("app_image", uid=eve, p_coll="snap", p_id="s0") is None
    now = rpc("app_load", uid=b)["now"]
    rpc("app_delete", uid=a, p_coll="snap", p_id="s0")
    assert ("snap", "s0") not in docs(rpc, b) and docs(rpc, b, now)["snap", "s0"]["del"]
    for i in range(1, 63):
        put(rpc, a, "snap", f"s{i}", img=IMG, ts=i)
    left = [k for k in docs(rpc, b) if k[0] == "snap"]
    assert len(left) == 60 and ("snap", "s1") not in left


def test_diary_photos(rpc, url, pair):
    a, b = pair[0][0], pair[1][0]

    def photo(who, id):
        return rpc("app_image", uid=who, p_coll="photo", p_id=id)
    for i in ("p1", "p2"):
        put(rpc, a, "photo", i, img=IMG, of="d1")
    put(rpc, a, "diary", "d1", title="t", photos=[{"id": "p1", "thumb": "x"}, {"id": "p2", "thumb": "x"}])
    assert photo(b, "p1") == IMG and photo(google_user(url, "eve@example.com"), "p1") is None
    assert not [k for k in docs(rpc, b) if k[0] == "photo"]              # picture bytes are only sent on request
    fails("forbidden", put, rpc, b, "photo", "p1", img="x", of="d1")
    put(rpc, a, "diary", "d1", title="t", photos=[{"id": "p2", "thumb": "x"}])
    assert photo(b, "p1") is None and photo(b, "p2") == IMG
    rpc("app_delete", uid=a, p_coll="diary", p_id="d1")
    assert photo(b, "p2") is None


def test_outbox_and_notification_choices(rpc, people):
    (a, a_id), (b, b_id) = people
    put(rpc, a, "status", a_id, emoji="😍", label="loved")
    assert rpc("bot_outbox") == []       # nobody to tell yet
    rpc("app_join", uid=b, p_code=rpc("app_invite", uid=a))
    put(rpc, a, "status", a_id, emoji="1", label="sad")
    assert rpc("bot_outbox") == []       # the partner has no Telegram
    rpc("bot_link", p_tg=2, p_code=rpc("app_link", uid=b)["code"])
    for i, label in enumerate(("sad", "happy", "calm", "tired", "meh"), 2):
        put(rpc, a, "status", a_id, emoji=str(i), label=label)
    assert docs(rpc, b)["status", a_id]["data"]["hist"] == ["2", "3", "4", "5", "6"]
    for i in (1, 2):
        put(rpc, a, "miss", a_id, count=i)  # the second one within five minutes stays quiet
    put(rpc, a, "events", "bday_" + a_id, title="")
    rows = rpc("bot_outbox")
    assert [(r["kind"], r["tg_id"], r["name"]) for r in rows] == [("status", 2, "Ali"), ("miss", 2, "Ali")] and rows[0]["data"]["label"] == "meh"
    assert len(rpc("bot_outbox")) == 2   # stays until acknowledged
    for r in rows:
        rpc("bot_ack", p_id=r["id"])
    rpc("app_notify", uid=b, p_notify={"status": False, "diary": False})
    put(rpc, a, "note", a_id, text="hi")
    put(rpc, a, "diary", "d", title="t")
    assert rpc("bot_outbox") == []
    put(rpc, a, "snap", "s", img=IMG)
    assert [(r["kind"], r["img"]) for r in rpc("bot_outbox")] == [("snap", IMG)]
    rpc("app_notify", uid=b, p_notify={"all": False})
    put(rpc, a, "snap", "s2", img=IMG)
    assert len(rpc("bot_outbox")) == 1 and rpc("app_load", uid=b)["notify"] == {"all": False}
    fails("bad_data", rpc, "app_notify", uid=b, p_notify={"x": "y" * 600})


def test_daily_question(rpc, pair):
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "none"
    assert len(rpc("bot_question", p_day="2026-01-01", p_q=3)) == 2
    assert rpc("bot_question", p_day="2026-01-01", p_q=3) == []
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "saved"
    assert rpc("bot_answer", p_tg=1, p_text="a", p_since="2026-01-01")["status"] == "dup"
    r = rpc("bot_answer", p_tg=2, p_text="b", p_since="2026-01-01")
    assert r["status"] == "both" and {a["text"] for a in r["answers"]} == {"a", "b"}


def test_reminders_are_handed_out_once(rpc, pair):
    put(rpc, pair[0][0], "events", "e", title="t", date="2026-01-01")
    assert len(rpc("bot_reminders", p_day="2026-01-01")) == 2
    assert rpc("bot_reminders", p_day="2026-01-01") is None
    assert len(rpc("bot_reminders", p_day="2026-01-02")) == 2


def test_erase_removes_own_data_only(rpc, url, pair):
    (a, a_id), (b, b_id) = pair
    put(rpc, a, "photo", "p", img=IMG, of="d1")
    put(rpc, a, "diary", "d1", title="mine", photos=[{"id": "p", "thumb": "x"}])
    put(rpc, a, "meta", "u" + a_id, name="Ali")
    put(rpc, a, "meta", "couple", since="2020-01-01")
    put(rpc, b, "diary", "d2", title="hers")
    rpc("app_erase", uid=a, p_reason="breakup")
    assert set(docs(rpc, b)) == {("diary", "d2"), ("meta", "couple")}
    assert rpc("app_image", uid=b, p_coll="photo", p_id="p") is None
    assert rpc("app_load", uid=b)["partner"] is None
    fails("google_required", rpc, "app_load", uid=a)                      # the old session is worth nothing
    fails("google_required", rpc, "app_load", p_init=init_data(1))
    assert docs(rpc, google_user(url, "ali@example.com")) == {}           # signing up again starts empty
    rpc("app_erase", uid=b, p_reason="Free text with a name")
    with psycopg.connect(url) as c:
        assert c.execute("select count(*) from docs").fetchone()[0] == 0
        assert [r[0] for r in c.execute("select reason from departures order by at")] == ["breakup", None]
