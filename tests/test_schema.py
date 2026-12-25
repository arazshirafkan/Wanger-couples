import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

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


def reminders(rpc, url):
    """A new day for everyone."""
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("update members set reminded = null")
    return rpc("bot_reminders", p_hour=0)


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
    tables = "docs members invites link_codes tg_pending outbox answers questions_sent app_config departures messages push_subs circles circle_members posts hearts reports blocks poll_votes spicy_cards".split()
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
    assert rpc("app_load", uid=a)["partner"] == {"id": people[1][1], "name": "Sara", "tz": None}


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
    assert rpc("app_load", uid=a)["partner"] == {"id": b_id, "name": "Sahar", "tz": None}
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


def test_private_cycle_never_leaves_the_server(rpc, url, pair):
    (a, _), (b, b_id) = pair
    k = ("cycle", b_id)
    put(rpc, b, *k, start="2026-01-01", len=28, share=True)
    assert k in docs(rpc, a)
    t = rpc("app_load", uid=a)["now"]
    put(rpc, b, *k, start="2026-01-01", len=28, share=False)
    assert k not in docs(rpc, a) and k in docs(rpc, b)
    d = docs(rpc, a, t)[k]
    assert d["del"] and d["data"] == {}
    assert [(r["tg_id"], r["own"]) for r in reminders(rpc, url) if r["coll"] == "cycle"] == [(2, True)]


def test_surprise_events(rpc, url, pair):
    (a, _), (b, _) = pair
    t = rpc("app_load", uid=b)["now"]
    put(rpc, a, "events", "s", title="Party", date="2026-01-01", surprise=True)
    assert ("events", "s") in docs(rpc, a) and ("events", "s") not in docs(rpc, b)
    assert docs(rpc, b, t)["events", "s"]["data"] == {} and rpc("bot_outbox") == []
    fails("forbidden", put, rpc, b, "events", "s", title="found it")
    assert [r["tg_id"] for r in reminders(rpc, url)] == [1]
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


def test_daily_question(rpc, url, pair):
    (a, _), (b, _) = pair
    q = rpc("app_load", uid=a)["question"]
    assert 0 <= q["q"] < 30 and q["mine"] is None and q["ready"] is False and rpc("app_load", uid=b)["question"] == q
    assert [m["tg_id"] for m in rpc("bot_question", p_hour=0)] == [1, 2] and rpc("bot_question", p_hour=0) == []
    fails("bad_data", rpc, "app_answer", uid=a, p_text="  ")
    assert rpc("app_answer", uid=a, p_text="mine")["status"] == "saved" and rpc("bot_answer", p_tg=1, p_text="again")["status"] == "dup"
    hers = rpc("app_load", uid=b)["question"]
    assert hers["ready"] and hers["theirs"] is None and "mine" not in str(rpc("bot_outbox"))    # sealed until she answers too
    r = rpc("bot_answer", p_tg=2, p_text="hers")
    assert (r["status"], r["text"]) == ("both", "mine")
    assert rpc("app_load", uid=a)["question"]["theirs"] == "hers"
    assert [(o["kind"], o["tg_id"]) for o in rpc("bot_outbox") if o["kind"] in ("answered", "both")] == [("answered", 2), ("both", 1)]
    assert [(x["mine"], x["theirs"]) for x in rpc("app_answers", uid=b)] == [("hers", "mine")]


def test_question_is_announced_even_if_nobody_opened_the_app(rpc, pair):
    # nobody has opened the app today: the question does not exist yet
    assert [m["tg_id"] for m in rpc("bot_question", p_hour=0)] == [1, 2]


def test_who_is_left_out_of_the_question(rpc, pair):
    rpc("app_answer", uid=pair[0][0], p_text="early")
    rpc("app_notify", uid=pair[1][0], p_notify={"question": False})
    assert rpc("bot_question", p_hour=0) == []


def test_reminders_are_handed_out_once_at_the_local_hour(rpc, url, pair):
    put(rpc, pair[0][0], "events", "e", title="Trip", date="2026-01-02", icon="❤️", repeat="year")
    zones = {"Pacific/Kiritimati": None, "Etc/GMT+12": None}
    for (uid, _), tz in zip(pair, zones):
        rpc("app_tz", uid=uid, p_tz=tz)
    rpc("app_tz", uid=pair[0][0], p_tz="Mars/Base")                         # unknown: ignored
    assert rpc("app_load", uid=pair[0][0])["tz"] == "Pacific/Kiritimati"
    rows = rpc("bot_reminders", p_hour=0)
    assert len(rows) == 2 and len({r["day"] for r in rows}) == 2            # 26 hours apart: never the same date
    assert rpc("bot_reminders", p_hour=0) is None
    assert rpc("bot_reminders", p_hour=24) is None


def test_age_and_limits(rpc, url, pair):
    a, a_id = pair[0]
    fails("too_young", put, rpc, a, "meta", "u" + a_id, name="x", bday="2020-01-01")
    put(rpc, a, "meta", "u" + a_id, name="x", bday="1990-01-01")
    for i in range(80):
        put(rpc, a, "act", f"c{i}", name="x", emoji="x")
    fails("too_many", put, rpc, a, "act", "more", name="x", emoji="x")
    put(rpc, a, "act", "c1", name="changed", emoji="x")                      # an edit is not a new row


def test_export(rpc, pair):
    (a, a_id), (b, b_id) = pair
    put(rpc, a, "note", a_id, text="from me")
    put(rpc, b, "note", b_id, text="from her")
    rpc("app_send", uid=a, p_key="k", p_kind="text", p_text="hello")
    text = str(rpc("app_export", uid=a))
    assert "from me" in text and "hello" in text and "ali@example.com" in text and "from her" not in text and "sara@" not in text


@pytest.fixture
def women(rpc, url):
    """Four accounts with made-up names in the circles."""
    out = []
    for name in ("w1", "w2", "w3", "w4"):
        uid = google_user(url, name + "@example.com")
        me = rpc("app_load", uid=uid)["me"]
        put(rpc, uid, "meta", "u" + me, name="Real " + name, gender="female")
        rpc("app_circle_name", uid=uid, p_handle="Nick " + name, p_face="🌙")
        out.append((uid, me))
    return out


def room(rpc, uid, topic="pain", lang="en"):
    return next(r["id"] for r in rpc("app_circles", uid=uid, p_lang=lang)["rooms"] if r["topic"] == topic)


def seen(rpc, uid, c, parent=None):
    return [p["text"] for p in rpc("app_posts", uid=uid, p_circle=c, p_parent=parent)]


def test_who_may_enter_the_circles(rpc, url, pair):
    (a, a_id), (b, b_id) = pair
    put(rpc, a, "meta", "u" + a_id, name="Ali", gender="male")
    fails("circle_closed", rpc, "app_circles", uid=a, p_lang="en")
    put(rpc, b, "cycle", b_id, start="2026-01-01")                           # tracks a cycle, gender not given
    assert rpc("app_circles", uid=b, p_lang="en") == {"me": None}
    fails("circle_name", rpc, "app_posts", uid=b, p_circle=1)
    for bad in ("x", "@sara", "a.com", "   ", "12", "x" * 21):
        fails("bad_name", rpc, "app_circle_name", uid=b, p_handle=bad, p_face="🌙")
    rpc("bot_setup", p_secret="00", p_username="us_bot")                     # nobody moderates
    fails("circle_closed", rpc, "app_circles", uid=b, p_lang="en")
    assert rpc("app_load", uid=b)["circle"] is False


def test_circle_posts(rpc, women):
    (a, a_id), (b, _), (c, _), _ = women
    fails("taken", rpc, "app_circle_name", uid=a, p_handle="nick W2", p_face="🌙")
    r = room(rpc, a)
    assert r == room(rpc, b) != room(rpc, a, lang="fa")
    p = rpc("app_post", uid=a, p_circle=r, p_text="Heat helps")
    rpc("app_post", uid=b, p_circle=r, p_text="Same", p_parent=p)
    got = rpc("app_posts", uid=c, p_circle=r)
    assert (got[0]["handle"], got[0]["replies"], got[0]["mine"]) == ("Nick w1", 1, False)
    assert "Real" not in str(got) and a_id not in str({k: v for k, v in got[0].items() if k != "ts"})
    assert rpc("app_heart", uid=b, p_post=p) is True and rpc("app_posts", uid=c, p_circle=r)[0]["hearts"] == 1
    assert rpc("app_heart", uid=b, p_post=p) is False
    for bad in ("see www.x.com", "t.me/abc", "write @someone", "call 0912 345 6789", "زنگ بزن ۰۹۱۲۳۴۵۶۷۸۹", "shop.ir"):
        fails("no_contact", rpc, "app_post", uid=a, p_circle=r, p_text=bad)
    rpc("app_post", uid=a, p_circle=r, p_text="My cycle was 28, 31 and 35 days. On 2026-01-05 it came.")
    fails("gone", rpc, "app_post", uid=a, p_circle=r, p_text="x", p_parent=99999)
    rpc("app_post_delete", uid=b, p_post=p)
    assert "Heat helps" in seen(rpc, a, r)                                   # only her own
    rpc("app_post_delete", uid=a, p_post=p)
    assert seen(rpc, a, r, None) == ["My cycle was 28, 31 and 35 days. On 2026-01-05 it came."]
    for i in range(8):                                                       # she already wrote one that is still there
        rpc("app_post", uid=a, p_circle=r, p_text=f"n{i}")
    rpc("app_post", uid=a, p_circle=r, p_text="tenth")
    fails("too_many", rpc, "app_post", uid=a, p_circle=r, p_text="too much")


def test_partner_and_blocked_people_see_nothing(rpc, pair, women):
    (a, a_id), (b, b_id) = pair
    for uid, me, nick in ((a, a_id, "Sun"), (b, b_id, "Sea")):
        put(rpc, uid, "meta", "u" + me, name="x", gender="female")
        rpc("app_circle_name", uid=uid, p_handle=nick, p_face="🌙")
    r = room(rpc, a)
    p = rpc("app_post", uid=a, p_circle=r, p_text="about my relationship")
    assert seen(rpc, b, r) == [] and seen(rpc, women[0][0], r) == ["about my relationship"]
    for fn in ("app_heart", "app_block"):
        fails("gone", rpc, fn, uid=b, p_post=p)
    fails("gone", rpc, "app_posts", uid=b, p_circle=r, p_parent=p)
    rpc("app_post", uid=women[0][0], p_circle=r, p_text="reply", p_parent=p)
    note = [o for o in rpc("bot_outbox") if o["kind"] == "reply"]
    assert [(o["tg_id"], o["data"]) for o in note] == [(1, {})]              # the notice gives nothing away
    rpc("app_block", uid=women[1][0], p_post=p)
    assert seen(rpc, women[1][0], r) == [] and rpc("app_circles", uid=women[1][0], p_lang="en")["me"]["blocked"] == 1
    rpc("app_unblock", uid=women[1][0])
    assert seen(rpc, women[1][0], r) == ["about my relationship"]


def test_small_circles(rpc, url, women):
    (a, _), (b, _), (c, _), _ = women
    own = rpc("app_circle_new", uid=a, p_name="Friends", p_about="us")
    code = rpc("app_circles", uid=a, p_lang="en")["own"][0]["code"]
    fails("gone", rpc, "app_posts", uid=b, p_circle=own)
    fails("gone", rpc, "app_post", uid=b, p_circle=own, p_text="x")
    assert rpc("app_circle_join", uid=b, p_code="NOPE") is None and rpc("app_circle_join", uid=b, p_code=code.lower()) == own
    p = rpc("app_post", uid=b, p_circle=own, p_text="hi")
    fails("gone", rpc, "app_heart", uid=c, p_post=p)
    fails("forbidden", rpc, "app_block", uid=b, p_post=rpc("app_post", uid=a, p_circle=own, p_text="mine"), p_kick=True)
    rpc("app_block", uid=a, p_post=p, p_kick=True)
    fails("gone", rpc, "app_posts", uid=b, p_circle=own)
    assert rpc("app_circle_join", uid=b, p_code=code) is None                # the old code is dead
    with psycopg.connect(url, autocommit=True) as db:
        db.execute("insert into circle_members select %s, g from generate_series(5000, 5048) g", [own])
    new = rpc("app_circles", uid=a, p_lang="en")["own"][0]["code"]
    fails("circle_full", rpc, "app_circle_join", uid=c, p_code=new)
    rpc("app_circle_leave", uid=a, p_circle=own)
    assert rpc("app_circles", uid=a, p_lang="en")["own"] == []


def test_moderation(rpc, women):
    (a, _), *others = women
    r = room(rpc, a)
    p, q = (rpc("app_post", uid=a, p_circle=r, p_text=x) for x in ("bad", "fine"))
    fails("bad_data", rpc, "app_report", uid=a, p_post=p, p_reason="spam")
    for uid, _ in others[:2]:
        rpc("app_report", uid=uid, p_post=p, p_reason="abuse")
        rpc("app_report", uid=uid, p_post=p, p_reason="abuse")                # counts once
    assert "bad" in seen(rpc, others[2][0], r)
    rpc("app_report", uid=others[2][0], p_post=p, p_reason="spam")
    assert seen(rpc, others[2][0], r) == ["fine"] and seen(rpc, a, r) == ["fine", "bad"]
    reports = rpc("bot_reports")
    assert [(x["post"], x["handle"], x["hidden"]) for x in reports] == [(p, "Nick w1", True)] and rpc("bot_reports") == []
    assert rpc("bot_moderate", p_post=p, p_action="keep") and "bad" in seen(rpc, others[2][0], r)
    fails("permission denied", rpc, "bot_moderate", role="authenticated", p_post=p, p_action="ban")
    assert rpc("bot_moderate", p_post=q, p_action="ban") and seen(rpc, others[0][0], r) == []
    fails("circle_banned", rpc, "app_circles", uid=a, p_lang="en")
    assert rpc("app_load", uid=a)["circle"] is False and rpc("bot_moderate", p_post=q, p_action="remove") is False


def test_erase_leaves_nothing_in_the_circles(rpc, url, women):
    (a, a_id), (b, _), *_ = women
    r = room(rpc, a)
    own = rpc("app_circle_new", uid=a, p_name="Mine")
    p = rpc("app_post", uid=a, p_circle=r, p_text="x")
    rpc("app_heart", uid=a, p_post=rpc("app_post", uid=b, p_circle=r, p_text="y"))
    rpc("app_post", uid=b, p_circle=r, p_text="reply", p_parent=p)
    rpc("app_erase", uid=a)
    with psycopg.connect(url) as db:
        for sql in ("select 1 from circles where owner = %s", "select 1 from posts where author = %s", "select 1 from hearts where member = %s", "select 1 from circle_members where member = %s"):
            assert db.execute(sql, [a_id]).fetchone() is None
    assert seen(rpc, b, r) == ["y"] and own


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


SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "B" * 87, "auth": "a" * 22}}


def say(rpc, uid, key, text="hi", **a):
    return rpc("app_send", uid=uid, **{"p_key": key, "p_kind": "text", "p_text": text, **a})


def test_chat(rpc, url, pair):
    (a, a_id), (b, _) = pair
    first = say(rpc, a, "k1", "سلام")
    assert say(rpc, a, "k1", "again") == first                          # a retry does not send twice
    assert rpc("app_load", uid=b)["unread"] == 1 and rpc("app_load", uid=a)["unread"] == 0
    row, = rpc("bot_outbox")
    assert (row["kind"], row["tg_id"], row["data"]["text"]) == ("chat", 2, "سلام")
    got = rpc("app_chat", uid=b, p_read=True)
    assert [(m["author"], m["text"]) for m in got["msgs"]] == [(a_id, "سلام")] and rpc("bot_outbox") == []
    assert rpc("app_chat", uid=a)["read"] == first["id"] and rpc("app_load", uid=b)["unread"] == 0
    say(rpc, a, "k2")
    assert rpc("bot_outbox") == []                                      # she is looking at the chat right now
    eve = google_user(url, "eve@example.com")
    fails("no_partner", say, rpc, eve, "x")
    assert rpc("app_chat", uid=eve)["msgs"] == []
    for bad in ({"p_text": "  "}, {"p_text": "x" * 4001}, {"p_kind": "html"}, {"p_kind": "photo", "p_media": "http://x"},
                {"p_kind": "voice", "p_media": "data:text/html,x", "p_secs": 1}):
        fails("bad_data", say, rpc, a, "bad", **bad)
    fails("bad_data", say, rpc, a, "")
    fails("too_large", say, rpc, a, "big", p_kind="photo", p_media=IMG + "x" * 900000, p_thumb=IMG)
    pic = say(rpc, b, "k1", "look", p_kind="photo", p_media=IMG + "big", p_thumb=IMG)
    assert rpc("app_chat", uid=a)["msgs"][-1]["thumb"] == IMG and rpc("app_image", uid=a, p_coll="chat", p_id=str(pic["id"])) == IMG + "big"
    assert rpc("app_image", uid=eve, p_coll="chat", p_id=str(pic["id"])) is None
    t = rpc("app_chat", uid=a)["now"]
    rpc("app_unsend", uid=a, p_id=pic["id"])                            # not a's message
    assert rpc("app_image", uid=a, p_coll="chat", p_id=str(pic["id"]))
    rpc("app_unsend", uid=b, p_id=pic["id"])
    assert rpc("app_image", uid=a, p_coll="chat", p_id=str(pic["id"])) is None
    assert [m["key"] for m in rpc("app_chat", uid=a, p_since=t)["msgs"] if m["del"]] == ["k1"]
    assert [r for r in rpc("bot_outbox") if r["kind"] == "chat"] == []  # a withdrawn message is not announced either
    for i in range(45):
        say(rpc, a, f"n{i}", str(i))
    last = rpc("app_chat", uid=b)["msgs"]
    assert len(last) == 40 and last[-1]["text"] == "44"
    assert [m["text"] for m in rpc("app_chat", uid=b, p_before=last[0]["id"])["msgs"]][-1] == "4"


def test_web_notifications(rpc, url, people):
    (a, a_id), (b, _) = people
    rpc("app_join", uid=b, p_code=rpc("app_invite", uid=a))
    assert rpc("bot_vapid", p_private="p1", p_public="q1") == "p1" == rpc("bot_vapid", p_private="p2", p_public="q2")
    assert rpc("app_load", uid=b)["push"] == "q1"
    for bad in ("http://fcm.googleapis.com/x", "https://evil.test/x", "https://fcm.googleapis.com.evil.test/x", "https://fcm.googleapis.com@evil.test/", "https://10.0.0.1/"):
        fails("bad_data", rpc, "app_push", uid=b, p_sub={**SUB, "endpoint": bad})
    rpc("app_push", uid=b, p_sub=SUB)
    put(rpc, a, "note", a_id, text="hi")
    assert rpc("bot_outbox") == []                                      # she has no Telegram
    row, = rpc("bot_outbox", p_via="push")
    assert row["subs"][0]["endpoint"] == SUB["endpoint"] and row["kind"] == "note"
    rpc("bot_link", p_tg=2, p_code=rpc("app_link", uid=b)["code"])
    say(rpc, a, "k")
    assert [r["kind"] for r in rpc("bot_outbox")] == ["chat"] and [r["kind"] for r in rpc("bot_outbox", p_via="push")] == ["note", "chat"]
    rpc("app_push", uid=a, p_sub=SUB)                                   # someone else signs in on that browser
    put(rpc, a, "note", a_id, text="2")
    assert not any(r["subs"] for r in rpc("bot_outbox", p_via="push"))
    rpc("app_push_off", uid=b, p_endpoint=SUB["endpoint"])              # not hers any more
    put(rpc, a, "events", "e", title="t", date="2026-01-01")
    assert [bool(r["subs"]) for r in reminders(rpc, url) if r["tg_id"] is None] == [True]
    rpc("bot_push_gone", p_endpoint=SUB["endpoint"])
    assert len(reminders(rpc, url)) == 1


def test_partner_hears_when_a_period_starts(rpc, url, pair):
    (a, a_id), _ = pair
    with psycopg.connect(url) as c:
        today, before = c.execute("select current_date::text, (current_date - 28)::text").fetchone()
    put(rpc, a, "cycle", a_id, start=before, len=28, share=True)
    assert rpc("bot_outbox") == []                                      # an old one is not news
    put(rpc, a, "cycle", a_id, start=today, len=28, share=False)
    assert rpc("bot_outbox") == []
    put(rpc, a, "cycle", a_id, start=before, len=28, share=True)
    put(rpc, a, "cycle", a_id, start=today, len=28, share=True)
    assert [(r["kind"], r["tg_id"]) for r in rpc("bot_outbox")] == [("cycle", 2)]


def test_symptoms_stay_private(rpc, pair):
    (a, a_id), (b, _) = pair
    put(rpc, a, "cycle", a_id, start="2026-01-01", len=28, share=True)
    put(rpc, a, "log", a_id + "_2026-01-01", flow="f_med", note="secret")
    assert ("log", a_id + "_2026-01-01") in docs(rpc, a) and "_2026-01-01" not in str(rpc("app_load", uid=b, p_since=1)) and rpc("bot_outbox") == []
    fails("forbidden", put, rpc, b, "log", a_id + "_2026-01-02", note="x")
    rpc("app_delete", uid=a, p_coll="cycle", p_id=a_id)
    assert not [k for k in docs(rpc, a) if k[0] in ("log", "cycle")]


def test_mood_of_each_day(rpc, pair):
    (a, a_id), (b, _) = pair
    put(rpc, a, "status", a_id, emoji="1", label="sad")                 # an old app sends no day
    for i in range(405):
        put(rpc, a, "status", a_id, emoji="1", label="happy", day=str(date(2025, 1, 1) + timedelta(days=i)))
    days = docs(rpc, b)["status", a_id]["data"]["days"]
    assert len(days) == 400 and days["2026-02-09"] == "happy" and "2025-01-05" not in days


def test_unpair(rpc, pair):
    (a, a_id), (b, b_id) = pair
    put(rpc, a, "diary", "d1", title="mine")
    put(rpc, b, "diary", "d2", title="hers")
    put(rpc, a, "meta", "couple", since="2020-01-01")
    say(rpc, a, "k")
    old = rpc("app_load", uid=b)["couple"]
    rpc("app_unpair", uid=a)
    x, y = rpc("app_load", uid=a), rpc("app_load", uid=b)
    assert x["partner"] is None and y["partner"] is None and len({x["couple"], y["couple"], old}) == 3
    assert set(docs(rpc, a)) == {("diary", "d1")} and set(docs(rpc, b)) == {("diary", "d2")}
    assert rpc("app_chat", uid=b)["msgs"] == [] and rpc("bot_outbox") == []
    rpc("app_unpair", uid=a)                                            # nothing left to do
    assert rpc("app_join", uid=b, p_code=rpc("app_invite", uid=a)) == "joined"
    assert {("diary", "d1"), ("diary", "d2")} <= set(docs(rpc, a))


def kinds(rpc, tg):
    """What waits for one Telegram user; empties the queue."""
    rows = rpc("bot_outbox")
    for r in rows:
        rpc("bot_ack", p_id=r["id"])
    return [(r["kind"], r["data"]) for r in rows if r["tg_id"] == tg]


def test_quick_needs(rpc, pair):
    (a, a_id), (b, _) = pair
    kinds(rpc, 2)
    rpc("app_need", uid=a, p_kind="hug")
    [(kind, d)] = kinds(rpc, 2)
    assert kind == "need" and d["k"] == "hug"
    assert rpc("app_need_reply", uid=a, p_id=d["id"], p_re="ok") is False     # not one's own
    fails("bad_data", rpc, "app_need_reply", uid=b, p_id=d["id"], p_re="no")
    assert rpc("app_need_reply", uid=b, p_id=d["id"], p_re="coming") is True
    assert rpc("app_need_reply", uid=b, p_id=d["id"], p_re="ok") is False     # answered already
    assert docs(rpc, a)["need", d["id"]]["data"]["re"] == "coming"
    assert kinds(rpc, 1) == [("needre", {"k": "hug", "text": "", "re": "coming"})]
    fails("bad_data", rpc, "app_need", uid=a, p_kind="own", p_text=" ")
    fails("bad_data", rpc, "app_need", uid=a, p_kind="money")
    fails("forbidden", put, rpc, a, "need", d["id"], k="hug")                 # only through its own function
    fails("forbidden", rpc, "app_delete", uid=b, p_coll="need", p_id=d["id"])
    rpc("app_delete", uid=a, p_coll="need", p_id=d["id"])
    fails("too_many", lambda: [rpc("app_need", uid=a, p_kind="warm") for _ in range(61)])


def test_nobody_to_ask(rpc, people):
    fails("no_partner", rpc, "app_need", uid=people[0][0], p_kind="hug")


def test_pause_and_choose_what_is_shared(rpc, pair):
    (a, a_id), (b, _) = pair
    put(rpc, a, "status", a_id, emoji="1", label="sad")
    put(rpc, a, "cycle", a_id, start="2026-01-01", share=True)
    put(rpc, a, "body", a_id, day="2026-01-01", sym=["y_cramps"])
    three = {("status", a_id), ("cycle", a_id), ("body", a_id)}
    assert three <= set(docs(rpc, b))
    now = rpc("app_load", uid=b)["now"]
    put(rpc, a, "priv", a_id, mood=False)
    assert three - set(docs(rpc, b)) == {("status", a_id)} and ("priv", a_id) not in docs(rpc, b, now)
    kinds(rpc, 2)
    put(rpc, a, "priv", a_id, paused=True)
    assert not three & set(docs(rpc, b)) and three <= set(docs(rpc, a))
    gone = docs(rpc, b, now)
    assert all(gone[k]["del"] and gone[k]["data"] == {} for k in three)       # an open app forgets them too
    put(rpc, a, "status", a_id, emoji="2", label="happy")
    put(rpc, a, "body", a_id, day="2026-01-02", sym=["y_head"])
    assert kinds(rpc, 2) == []                                                # and nothing is announced
    put(rpc, a, "priv", a_id)
    assert three <= set(docs(rpc, b, now))
    fails("forbidden", put, rpc, b, "priv", a_id)


def test_letters_stay_sealed(rpc, url, pair):
    (a, _), (b, _) = pair
    day, before = str(date.today() + timedelta(days=30)), str(date.today() - timedelta(days=2))
    fails("bad_data", put, rpc, a, "letter", "l0", text="hi", open=before)
    fails("bad_data", put, rpc, a, "letter", "l0", text="", open=day)
    put(rpc, a, "letter", "l1", text="secret", open=day)
    fails("forbidden", put, rpc, a, "letter", "l1", text="other", open=day)
    fails("forbidden", rpc, "app_delete", uid=b, p_coll="letter", p_id="l1")
    row = docs(rpc, b)["letter", "l1"]["data"]
    assert row == {"open": day} and rpc("app_letter", uid=b, p_id="l1") is None and rpc("app_letter", uid=a, p_id="l1") == "secret"
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("update docs set data = data || jsonb_build_object('open', (now() at time zone 'UTC')::date::text) where coll = 'letter'")
    assert docs(rpc, b)["letter", "l1"]["data"].keys() == {"open"} and rpc("app_letter", uid=b, p_id="l1") == "secret"
    due = [r for r in reminders(rpc, url) if r["coll"] == "letter"]
    assert [r["tg_id"] for r in due] == [2] and "secret" not in str(due) and due[0]["owner"] == "Ali"


def test_quiz_answers_are_hidden_until_both_have_played(rpc, pair):
    (a, a_id), (b, b_id) = pair
    kinds(rpc, 2)
    put(rpc, a, "quiz", f"know1_{a_id}", a=[0], g=[1])
    assert kinds(rpc, 2) == [("quiz", {})] and ("quiz", f"know1_{a_id}") not in docs(rpc, b)
    now = rpc("app_load", uid=b)["now"] + 5001
    put(rpc, b, "quiz", f"love_{b_id}", a=[0])
    assert ("quiz", f"know1_{a_id}") not in docs(rpc, b)                      # another quiz opens nothing
    put(rpc, b, "quiz", f"know1_{b_id}", a=[1], g=[0])
    assert docs(rpc, b, now)["quiz", f"know1_{a_id}"]["data"] == {"a": [0], "g": [1]} and ("quiz", f"know1_{b_id}") in docs(rpc, a)
    fails("forbidden", put, rpc, a, "quiz", f"know1_{b_id}", a=[1])


def test_games(rpc, url, pair):
    (a, a_id), (b, b_id) = pair
    put(rpc, a, "quiz", f"likely_{a_id}", a=[0])
    fails("forbidden", put, rpc, a, "game", "poker", next=b_id)
    kinds(rpc, 2)

    def seen(ago):
        with psycopg.connect(url, autocommit=True) as c:
            c.execute(f"update members set seen_at = now() - interval '{ago}'")
    seen("1 second")
    put(rpc, a, "game", "ttt", b="x--------", next=b_id)
    assert kinds(rpc, 2) == []                                                # both are playing: nothing to tell
    seen("5 minutes")
    put(rpc, b, "game", "ttt", b="xo-------", next=a_id)
    assert kinds(rpc, 1) == [("game", {})] and kinds(rpc, 2) == []
    assert docs(rpc, a)["game", "ttt"]["data"]["b"] == "xo-------"
    rpc("app_unpair", uid=a)
    assert ("game", "ttt") not in docs(rpc, a)


def test_adult_cards(rpc, url, pair, monkeypatch):
    import devserver
    (a, a_id), (b, b_id) = pair
    grown, on = {"bday": "1990-01-01"}, lambda uid: rpc("app_load", uid=uid)["spicy"]
    put(rpc, a, "meta", f"u{a_id}", **grown)
    put(rpc, b, "meta", f"u{b_id}", bday=f"{time.gmtime().tm_year - 17}-01-01")
    assert rpc("bot_spicy", p_cards={"en": [["one"], ["two"], ["three"]]})["on"] is False
    assert not on(a)
    fails("forbidden", rpc, "app_spicy", uid=a, p_level=1)                    # off until the owner says so
    assert rpc("bot_spicy", p_on=True)["on"] and rpc("bot_spicy")["on"]
    assert not on(a) and not on(b)                                            # one of them is 17
    put(rpc, b, "meta", f"u{b_id}")
    assert not on(a)                                                          # or has no birthday
    put(rpc, b, "meta", f"u{b_id}", **grown)
    assert on(a) and on(b)
    for country in ("IR", "XX", "T1", ""):
        monkeypatch.setitem(devserver.COUNTRY, "cf-ipcountry", country)
        assert not on(a)
    monkeypatch.setitem(devserver.COUNTRY, "cf-ipcountry", "US")

    kinds(rpc, 2)
    assert rpc("app_spicy", uid=a, p_level=3) == {"mine": 3, "level": 0, "cards": []}
    assert rpc("app_spicy", uid=b) == {"mine": 0, "level": 0, "cards": []} and kinds(rpc, 2) == []  # nobody is told
    assert "cards_18" not in json.dumps(rpc("app_load", uid=b))
    assert rpc("app_spicy", uid=b, p_level=2) == {"mine": 2, "level": 2, "cards": [["one"], ["two"]]}
    assert rpc("app_spicy", uid=a)["level"] == 2
    assert rpc("app_spicy", uid=a, p_level=0)["cards"] == [] and rpc("app_spicy", uid=b)["cards"] == []
    rpc("app_spicy", uid=a, p_level=1)
    rpc("bot_spicy", p_on=False)
    fails("forbidden", rpc, "app_spicy", uid=a)
    fails("forbidden", rpc, "app_spicy", uid=a, p_level=0)
    rpc("app_unpair", uid=a)
    with psycopg.connect(url) as c:
        assert c.execute("select sum(spicy) from members").fetchone()[0] == 0  # a yes is meant for one person


def test_weekly_poll(rpc, url, pair):
    (a, _), (b, _) = pair
    r = rpc("app_poll", uid=a)
    assert r["mine"] is None and r["counts"] is None and 0 <= r["q"] < 6
    rpc("app_poll", uid=b, p_choice=2)
    assert rpc("app_poll", uid=a)["theirs"] is None
    assert rpc("app_poll", uid=a, p_choice=1) | {"q": 0} == {"q": 0, "mine": 1, "theirs": 2, "counts": None}
    assert rpc("app_poll", uid=a, p_choice=0)["mine"] == 1                    # one vote a week
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("insert into poll_votes select date_trunc('week', now() at time zone 'UTC')::date, -i, 0 from generate_series(1, 8) i")
    assert rpc("app_poll", uid=a)["counts"] == [8, 1, 1]


def test_recap_counts(rpc, pair):
    (a, _), (b, _) = pair
    say(rpc, a, "k1")
    rpc("app_answer", uid=a, p_text="x")
    d = {"p_from": str(date.today() - timedelta(days=2)), "p_to": str(date.today() + timedelta(days=1))}
    assert rpc("app_recap", uid=b, **d) == {"messages": 1, "answers": 0}
    rpc("app_answer", uid=b, p_text="y")
    assert rpc("app_recap", uid=b, **d) == {"messages": 1, "answers": 1}
    assert rpc("app_recap", uid=b, p_from="2020-01-01", p_to="2020-02-01") == {"messages": 0, "answers": 0}


def test_pill_and_morning(rpc, url, pair):
    (a, a_id), (b, _) = pair
    with psycopg.connect(url, autocommit=True) as c:
        put(rpc, a, "priv", a_id, pill={"time": c.execute("select to_char(greatest(now() at time zone 'UTC' - interval '5 minutes', date_trunc('day', now() at time zone 'UTC')), 'HH24:MI')").fetchone()[0]})
    assert [r["tg_id"] for r in rpc("bot_pills")] == [1] and rpc("bot_pills") == []
    assert rpc("bot_act", p_tg=1, p_kind="pill")["status"] == "done"
    assert re.fullmatch(r"\d{4}-\d\d-\d\d", docs(rpc, a)["priv", a_id]["data"]["pill"]["taken"])
    assert not [r for r in reminders(rpc, url) if r["coll"] == "morning"]     # only for those who ask for it
    rpc("app_notify", uid=b, p_notify={"morning": True})
    put(rpc, a, "status", a_id, emoji="1", label="sad")
    put(rpc, a, "cycle", a_id, start="2026-01-01", share=False)
    [r] = [r for r in reminders(rpc, url) if r["coll"] == "morning"]
    assert r["tg_id"] == 2 and r["owner"] == "Ali" and r["data"]["mood"]["label"] == "sad" and "cycle" not in r["data"]


def test_telegram_buttons(rpc, pair, people):
    (a, a_id), (b, _) = pair
    kinds(rpc, 2)
    assert rpc("bot_act", p_tg=1, p_kind="mood", p_a="😊", p_b="happy") == {"status": "done", "lang": "en"}
    assert rpc("bot_act", p_tg=1, p_kind="miss")["status"] == rpc("bot_act", p_tg=1, p_kind="miss")["status"] == "done"
    rpc("bot_act", p_tg=1, p_kind="need", p_a="space")
    q = dict(kinds(rpc, 2))
    assert set(q) == {"status", "miss", "need"} and docs(rpc, a)["miss", a_id]["data"]["count"] == 2
    assert rpc("bot_act", p_tg=2, p_kind="re", p_a=q["need"]["id"], p_b="ok")["status"] == "done"
    assert rpc("bot_act", p_tg=2, p_kind="re", p_a=q["need"]["id"], p_b="ok")["status"] == "gone"
    assert rpc("bot_act", p_tg=9, p_kind="miss")["status"] == "none"
    rpc("app_unpair", uid=a)
    assert rpc("bot_act", p_tg=1, p_kind="need", p_a="hug")["status"] == "partner"
    assert not [k for k in docs(rpc, a) if k[0] == "need"]
