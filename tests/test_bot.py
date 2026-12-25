import asyncio
import datetime as dt
import importlib.util
import json
import os
import re
import shutil
import subprocess
import threading
from types import SimpleNamespace as NS

import pytest
from conftest import ROOT
from telegram.error import Forbidden, NetworkError

import bot
import logic
import texts

D = dt.date


def test_languages():
    """Every language is complete, and the generated files are up to date (i18n/build.py)."""
    spec = importlib.util.spec_from_file_location("build", ROOT / "i18n/build.py")
    build = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(build)
    out = build.outputs()
    assert len(out) == 28 and all(path.read_text("utf-8") == text for path, text in out.items())
    assert set(texts.TEXTS) == set(build.LANGS)
    web = "".join(p.read_text("utf-8") for p in (ROOT / "web/js").glob("*.js"))
    keys = json.loads((ROOT / "web/lang/en.json").read_text("utf-8"))
    used = set(re.findall(r"""\bt\(\s*"(\w+)\"""", web)) | set(re.findall(r'"(\w+)"', web)) | set(re.findall(r"\b(\w+):", web))
    assert not {k for k in re.findall(r'\bt\("(\w+)"[,)]', web) if k not in keys}
    computed = {"i1s", "i2s", "i3s", "i4s", "privacyText", "termsText", "privacyMore"} | {k for k in keys if re.fullmatch(r"(q|g|o|idea|cs|truth|dare|likely|rather|joke|chal)\d+|(words|time|gifts|help|touch)[12]|m_\w+", k) or k.startswith(("k_", "kt_", "a_", "z_", "l_", "sh_")) or k.startswith("c_") or re.fullmatch("(tod|ttt|likely|rather|joke|spicy)[TS]|spicy[0-3]", k) or k.endswith(("Tip", "Body", "Help"))}
    assert not set(keys) - used - computed, "texts that nothing shows"


def test_adult_cards():
    cards = json.loads((ROOT / "bot/spicy.json").read_text("utf-8"))
    assert set(cards) == set(texts.TEXTS)
    assert all([len(level) for level in levels] == [8, 8, 8] and all(sum(levels, [])) for levels in cards.values())
    assert not any(cards["en"][2][0] in f.read_text("utf-8") for f in (ROOT / "web").rglob("*.js*"))  # never on the public site


def test_pick():
    assert [texts.pick(c) for c in ("pt-br", "ZH-hans", "sv", None)] == ["pt", "zh", "en", "en"] and texts.pick("sv", "fa") == "fa"
    assert texts.label("de", "happy") == "Glücklich" and texts.label("de", "My {own}") == "My {own}"


def test_jalali():
    assert logic.to_jalali(D(2026, 3, 21)) == (1405, 1, 1)
    assert logic.to_jalali(D(2025, 3, 20)) == (1403, 12, 30)
    for i in range(0, 60000, 7):
        g = D(1925, 1, 1) + dt.timedelta(days=i)
        assert logic.from_jalali(*logic.to_jalali(g)) == g


def test_next_occurrence():
    n = logic.next_occurrence
    assert n({"date": "2000-02-29"}, D(2026, 2, 1)) == D(2026, 2, 28)
    assert n({"date": "2000-02-29"}, D(2027, 6, 1)) == D(2028, 2, 29)
    assert n({"date": "2030-05-05"}, D(2026, 1, 1)) == D(2030, 5, 5)
    assert n({"date": "2020-05-05", "repeat": "none"}, D(2026, 1, 1)) is None
    # 1 Farvardin 1403 fell on 20 March, in 1405 it is 21 March
    assert n({"date": "2024-03-20", "cal": "j"}, D(2026, 3, 1)) == D(2026, 3, 21)


def test_cycle():
    keys = [logic.cycle_phase({"start": "2026-01-01", "len": 28}, D(2026, 1, 1) + dt.timedelta(days=i))[2] for i in range(28)]
    assert [keys.count(k) for k in ("period", "follicular", "ovulation", "luteal", "pms")] == [5, 8, 3, 7, 5]
    starts = [logic.phase_starts_today({"start": "2026-01-01"}, D(2026, 1, 1) + dt.timedelta(days=i)) for i in range(29)]
    assert [s for s in starts if s] == ["ovulation", "pms", "near", "period"]   # the logged start itself was told already
    tested = {"start": "2026-01-01", "len": 28, "lh": "2026-01-17"}     # the egg follows a day after the test, the period 14 days later
    assert [logic.cycle_phase(tested, D(2026, 1, d))[1:] for d in (15, 18)] == [(32, "follicular"), (32, "ovulation")]
    assert logic.cycle_phase({**tested, "lh": "2025-12-20"}, D(2026, 1, 5))[1] == 28
    assert logic.phase_starts_today({"start": "2026-01-01", "mode": "preg"}, D(2026, 1, 24)) is None
    assert [logic.pregnancy_week("2026-10-08", d) for d in (D(2026, 1, 1), D(2026, 1, 8), D(2026, 10, 8), D(2027, 1, 1))] == [1, 2, 41, 43]
    ended = {"start": "2026-01-01", "end": "2026-01-03"}
    assert [logic.cycle_phase(ended, D(2026, 1, d))[2] for d in (3, 4)] == ["period", "follicular"]


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_web_and_bot_agree():
    """The app and the bot must show the same dates and the same names."""
    js = """
    const {pathToFileURL}=await import("node:url"),b=pathToFileURL(process.argv[1]+"/web/js/").href;
    const d=await import(b+"dates.js"),x=await import(b+"data.js"),out={o:[],c:[]};
    for(let i=0;i<40000;i+=37){const s=d.fromNum(-14000+i);for(const cal of["g","j"])out.o.push([s,cal,d.nextOccurrence({date:s,cal},"2027-03-01"),d.toJalali(s)])}
    for(let len=21;len<46;len++)for(let i=0;i<50;i++){const s=d.fromNum(20600+i),per=len%10,end=i%3?d.fromNum(20574+i%12):null,p=d.cyclePhase({start:"2026-05-01",len,per,end},s);out.c.push([{start:"2026-05-01",len,per,end},s,[p.day,p.len,p.key]])}
    for(let i=0;i<50;i++){const c={start:"2026-05-01",len:28,lh:d.fromNum(20574+i)};for(const at of[3,13,20,34]){const s=d.fromNum(20574+at),p=d.cyclePhase(c,s);out.c.push([c,s,[p.day,p.len,p.key]])}}
    out.w=Array.from({length:320},(_,i)=>d.pregnancyWeek("2026-10-08",d.fromNum(20440+i)));
    out.needs=x.NEEDS.map(q=>q.slice(0,2));out.replies=x.REPLIES;out.groups=x.SYMPTOM_GROUPS;out.symptoms=x.SYMPTOMS.map(q=>q[0]);
    out.l=[...x.MOODS,...x.ACTS].map(r=>r[0]);
    console.log(JSON.stringify(out))"""
    r = json.loads(subprocess.run(["node", "--input-type=module", "-e", js, str(ROOT)],
                                  capture_output=True, text=True, check=True).stdout)
    assert r["w"] == [logic.pregnancy_week("2026-10-08", D(1970, 1, 1) + dt.timedelta(days=20440 + i)) for i in range(320)]
    assert dict(r["needs"]) == bot.NEEDS and r["replies"] == bot.REPLIES
    assert {g: ["y_" + x for x in names.split()] for g, names in bot.GROUPS.items()} == r["groups"]
    for s, cal, nxt, jal in r["o"]:
        assert logic.next_occurrence({"date": s, "cal": cal}, D(2027, 3, 1)).isoformat() == nxt, (s, cal)
        assert list(logic.to_jalali(D.fromisoformat(s))) == jal
    for c, s, p in r["c"]:
        assert list(logic.cycle_phase(c, D.fromisoformat(s))) == p, (c, s)
    assert set(r["l"]) <= set(texts.TEXTS["en"]["labels"])


def on(day, rows):
    return [{**r, "day": day} for r in rows]


def test_bad_rows_do_not_stop_reminders():
    rows = [{"coll": "events", "data": {"title": "no date"}, "tg_id": 1, "lang": "fa", "owner": None},
            {"coll": "events", "data": {"date": "2000-01-02", "title": ""}, "tg_id": 1, "lang": "fa", "owner": "علی"},
            {"coll": "events", "data": {"date": "2000-01-02", "title": ""}, "tg_id": 2, "lang": None, "owner": "علی"},
            {"coll": "cycle", "data": {"start": "2026-01-01"}, "tg_id": 1, "lang": "de", "owner": "Sara"},
            {"coll": "cycle", "data": {"start": "2026-01-01"}, "tg_id": 3, "lang": "en", "owner": "Sara", "own": True}]
    got = [(r["tg_id"], plain(text)) for r, _, text in bot.reminder_messages(on("2026-01-02", rows))]
    assert [g[0] for g in got] == [1, 2]
    assert "تولد علی" in got[0][1] and "علی's birthday" in got[1][1]
    late = [(r["tg_id"], plain(text)) for r, _, text in bot.reminder_messages(on("2026-01-27", rows[3:]))]
    assert [i for i, _ in late] == [1, 3] and late[0][1] == texts.TEXTS["de"]["near"].format(name="Sara") and late[1][1] == texts.TEXTS["en"]["near_me"]
    assert [r["tg_id"] for r, _, _ in bot.reminder_messages(on("2026-01-23", rows[3:]))] == [1]   # the PMS note is for the partner


def plain(text):
    return text.replace("\u2068", "").replace("\u2069", "")


class FakeBot:
    username = "us_bot"

    def __init__(self, fail=None):
        self.sent, self.fail = [], fail or {}

    async def send_message(self, tg_id, text, **kw):
        if tg_id in self.fail:
            raise self.fail[tg_id]
        self.sent.append((tg_id, plain(text)))

    async def send_photo(self, tg_id, photo, caption, **kw):
        self.sent.append((tg_id, photo, plain(caption)))

    async def set_chat_menu_button(self, *a):
        pass


def test_web_push(monkeypatch):
    answers, got, gone = {"https://a": 201, "https://b": 410, "https://c": 503}, [], []

    def fake(sub, data, **kw):
        code = answers[sub["endpoint"]]
        if code != 201:
            raise bot.WebPushException("no", response=NS(status_code=code))
        got.append(json.loads(data))

    async def rpc(fn, **a):
        gone.append((fn, a))
    monkeypatch.setattr(bot, "webpush", fake)
    c = NS(bot_data={"vapid": "k", "db": NS(rpc=rpc)})

    def run(*names):
        return asyncio.run(bot.push(c, [{"endpoint": "https://" + n, "keys": {}} for n in names], "fa", "chat", "x" * 999))
    assert run("a", "b") is True and got[0]["go"] == "chat" and len(got[0]["body"]) == 300
    assert gone == [("bot_push_gone", {"p_endpoint": "https://b"})]
    assert run("c") is False and run() is True


def test_push_message_can_be_read_by_the_browser():
    """The real library encrypts with our keys; the browser side is played by http_ece."""
    import http_ece
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from pywebpush import WebPusher
    import base64
    browser, auth = ec.generate_private_key(ec.SECP256R1()), b"0123456789abcdef"
    point = browser.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    sub = {"endpoint": "https://x", "keys": {"p256dh": base64.urlsafe_b64encode(point).decode().rstrip("="), "auth": base64.urlsafe_b64encode(auth).decode().rstrip("=")}}
    body = WebPusher(sub).encode(b"hello", "aes128gcm")["body"]
    assert http_ece.decrypt(body, private_key=browser, auth_secret=auth, version="aes128gcm") == b"hello"
    from py_vapid import Vapid
    private, public = bot.vapid_keys()
    assert "k=" + public in Vapid.from_string(private).sign({"sub": "https://x.test", "aud": "https://x"})["Authorization"]


def test_whole_bot_flow(rpc, people, monkeypatch):
    from db import DB
    from devserver import google_user, serve
    server = serve()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(bot, "APP_URL", "https://x.test")
    monkeypatch.setattr(bot, "QUESTION_HOUR", 0)
    monkeypatch.setattr(bot, "REMINDER_HOUR", 0)
    monkeypatch.setattr(bot, "ADMIN", 7)
    assert len(texts.TEXTS["en"]["questions"]) == 30   # the database picks one of 30
    (a, a_id), (b_uid, _) = people

    async def go():
        db, b = DB(f"http://127.0.0.1:{server.server_address[1]}", "service"), FakeBot()

        def ctx(*args):
            return NS(bot=b, bot_data={"db": db}, args=list(args))

        def said(tg_id, text="", data=None):
            async def nothing(*a, **k):
                pass
            q = NS(data=data, answer=nothing, edit_message_reply_markup=nothing)
            return NS(effective_user=NS(id=tg_id, language_code={1: "fa", 2: "en-GB"}.get(tg_id)), message=NS(text=text), callback_query=q)

        async def sign_in(tg_id, uid):
            start = "g_" + rpc("app_link", uid=uid)["code"]
            await bot.start(said(tg_id), ctx(start))
            assert "•••@example.com" in b.sent[-1][1]           # asks before it links
            await bot.link(said(tg_id, data=start), ctx())
            return start

        await bot.start(said(1), ctx())
        assert b.sent == [(1, texts.TEXTS["fa"]["login"])]
        used = await sign_in(1, a)
        code = next(m for _, m in b.sent if "start=" in m).split("start=")[1]
        await bot.link(said(2, data=used), ctx())
        assert b.sent[-1] == (2, texts.TEXTS["en"]["expired"])
        await bot.start(said(2), ctx(code))                     # opens the invite first, signs in afterwards
        assert b.sent[-1] == (2, texts.TEXTS["en"]["login"])
        await sign_in(2, b_uid)
        assert (1, "💞 Sara به تو وصل شد!") in b.sent and (2, "💞 You are connected to Ali!") in b.sent

        def put(coll, id, **data):
            rpc("app_put", uid=a, p_coll=coll, p_id=id, p_data=data)
        put("status", a_id, emoji="🥰", label="inlove", act="My own {thing}")
        put("snap", "s", img="data:image/jpeg;base64,aGk=", text="hi")
        put("note", a_id, text="با {آکولاد}")
        b.sent.clear()
        b.fail = {2: NetworkError("down")}
        await bot.deliver(ctx())
        assert len(rpc("bot_outbox")) == 2   # both text messages wait, the photo went out
        b.fail = {}
        await bot.deliver(ctx())
        assert b.sent == [(2, b"hi", "📸 From Ali\nhi"), (2, "🥰 Ali feels: In love · My own {thing}"), (2, "📝 Ali wrote you:\nبا {آکولاد}")]

        b.sent.clear()
        b.fail = {1: Forbidden("blocked")}   # one person blocking the bot must not affect the other
        await bot.daily(ctx())
        await bot.daily(ctx())
        assert [s[0] for s in b.sent] == [2]
        b.fail = {}
        b.sent.clear()
        await bot.answer(said(1, "x" * 4096), ctx())
        await bot.answer(said(2, "y" * 4096), ctx())
        await bot.deliver(ctx())
        assert [s[0] for s in b.sent] == [1, 2, 2, 1] and "xxx" in b.sent[1][1] and "yyy" in b.sent[3][1] and "xxx" not in b.sent[2][1]

        rpc("app_put", uid=a, p_coll="meta", p_id="u" + a_id, p_data={"name": "Ali", "gender": "female"})
        other = google_user(os.environ["DATABASE_URL"], "third@example.com")
        o_id = rpc("app_load", uid=other)["me"]
        rpc("app_put", uid=other, p_coll="meta", p_id="u" + o_id, p_data={"gender": "female"})
        for uid, nick in ((a, "Sun"), (other, "Sea")):
            rpc("app_circle_name", uid=uid, p_handle=nick, p_face="🌙")
        room = rpc("app_circles", uid=a, p_lang="en")["rooms"][0]["id"]
        post = rpc("app_post", uid=other, p_circle=room, p_text="rude")
        rpc("app_report", uid=a, p_post=post, p_reason="abuse")
        b.sent.clear()
        await bot.reports(ctx())
        assert b.sent == [(7, "🚩 abuse\nSea:\n\nrude")]
        await bot.moderate(said(1, data=f"m_remove_{post}"), ctx())       # not the moderator
        assert len(rpc("app_posts", uid=a, p_circle=room)) == 1
        await bot.moderate(said(7, data=f"m_remove_{post}"), ctx())
        assert rpc("app_posts", uid=a, p_circle=room) == []
        await db.close()
    asyncio.run(go())
    server.shutdown()


def test_buttons_and_morning(rpc, people, monkeypatch):
    """Needs, moods and the pill from the chat, without opening the app."""
    from db import DB
    from devserver import serve
    server = serve()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(bot, "APP_URL", "https://x.test")
    monkeypatch.setattr(bot, "REMINDER_HOUR", 0)
    (a, a_id), (b_uid, b_id) = people
    marked = []

    class Bot(FakeBot):
        async def send_message(self, tg_id, text, reply_markup=None, **kw):
            await super().send_message(tg_id, text)
            marked.append([k.callback_data for line in reply_markup.inline_keyboard for k in line] if reply_markup else [])

    async def go():
        db, b = DB(f"http://127.0.0.1:{server.server_address[1]}", "service"), Bot()
        c = NS(bot=b, bot_data={"db": db}, args=[])

        def said(tg_id, text="", data=None):
            async def nothing(*a, **k):
                pass
            return NS(effective_user=NS(id=tg_id, language_code={1: "fa", 2: "en"}[tg_id]), message=NS(text=text),
                      callback_query=NS(data=data, answer=nothing, edit_message_reply_markup=nothing))
        await bot.quick(said(1, "/miss"), c)
        assert b.sent == [(1, texts.TEXTS["fa"]["login"])]
        for tg_id, uid in ((1, a), (2, b_uid)):
            await bot.link(said(tg_id, data="g_" + rpc("app_link", uid=uid)["code"]), c)
        b.sent.clear()
        await bot.tap(said(1, data="x_miss"), c)
        assert b.sent == [(1, texts.TEXTS["fa"]["needPartner"])]
        rpc("app_join", uid=b_uid, p_code=rpc("app_invite", uid=a))
        await bot.deliver(c)
        b.sent.clear(); marked.clear()

        await bot.quick(said(1, "/need@us_bot"), c)
        assert "x_need_hug" in marked[-1] and len(marked[-1]) == len(bot.NEEDS) and all(len(x) < 64 for x in marked[-1])
        await bot.tap(said(1, data="x_need_sweet"), c)
        await bot.deliver(c)
        assert b.sent[-1][0] == 2 and "Something sweet" in b.sent[-1][1] and "Chocolate" in b.sent[-1][1]
        assert len(marked[-1]) == 4 and all(len(x) < 64 for x in marked[-1])
        answer = next(x for x in marked[-1] if x.endswith("_buying"))
        await bot.tap(said(2, data=answer), c)
        await bot.deliver(c)
        assert b.sent[-1][0] == 1 and texts.label("fa", "a_buying") in b.sent[-1][1] and texts.label("fa", "k_sweet") in b.sent[-1][1]
        await bot.tap(said(2, data=answer), c)                  # the second tap is too late
        assert b.sent[-1] == (2, texts.TEXTS["en"]["gone"])
        await bot.quick(said(1, "/mood"), c)
        assert len(marked[-1]) == len(bot.MOODS)
        await bot.tap(said(1, data="x_mood_happy"), c)
        await bot.deliver(c)
        assert b.sent[-1] == (2, "😊 Ali feels: Happy")

        today = rpc("app_load", uid=a)["now"]
        today = dt.datetime.fromtimestamp(today / 1000, dt.UTC).date()
        rpc("app_put", uid=a, p_coll="cycle", p_id=a_id, p_data={"start": (today - dt.timedelta(days=1)).isoformat(), "len": 28, "per": 5, "share": True})
        rpc("app_put", uid=a, p_coll="body", p_id=a_id, p_data={"day": today.isoformat(), "sym": ["y_cramps", "Own <b>words</b>"]})
        rpc("app_put", uid=a, p_coll="letter", p_id="l1", p_data={"text": "secret", "open": (today + dt.timedelta(days=9)).isoformat()})
        await bot.deliver(c)
        said_all = "\n".join(m for i, m in b.sent if i == 2)
        assert "Cramps, Own <b>words</b>" in said_all and "sealed a letter" in said_all and "secret" not in said_all

        monkeypatch.setattr(bot, "ADMIN", 7)

        async def owner(who, *args):
            b.sent.clear()
            await bot.spicy(NS(effective_user=NS(id=who)), NS(bot=b, bot_data=c.bot_data, args=list(args)))
            return b.sent[-1][1] if b.sent else ""
        assert await owner(1, "on") == "" and "OFF" in await owner(7)          # only the owner
        assert "ON" in await owner(7, "on") and " IR " in await owner(7)
        assert " IR " not in (await owner(7, "allow", "ir")).split("/spicy")[0]
        assert " TR " in await owner(7, "block", "TR", "nonsense") and "OFF" in await owner(7, "off")

        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
            conn.execute("update members set seen_at = null")
        rpc("app_put", uid=a, p_coll="game", p_id="ttt", p_data={"next": b_id})
        await bot.deliver(c)
        assert b.sent[-1] == (2, texts.TEXTS["en"]["game"].format(name="Ali"))
        rpc("app_notify", uid=b_uid, p_notify={"morning": True})
        b.sent.clear()
        await bot.daily(c)
        text = next(m for i, m in b.sent if i == 2 and "Good morning" in m)
        assert "Period · Day 2 of 28" in text and "😊 Happy" in text and "💗 Cramps" in text and "💡" in text

        rpc("app_put", uid=a, p_coll="priv", p_id=a_id, p_data={"pill": {"time": dt.datetime.now(dt.UTC).strftime("%H:%M")}})
        b.sent.clear()
        await bot.pills(c)
        await bot.pills(c)
        assert b.sent == [(1, texts.TEXTS["fa"]["pill"])] and marked[-1] == ["x_pill"]
        await bot.tap(said(1, data="x_pill"), c)
        assert next(d for d in rpc("app_load", uid=a)["docs"] if d["coll"] == "priv")["data"]["pill"]["taken"] == today.isoformat()
        await db.close()
    asyncio.run(go())
    server.shutdown()
