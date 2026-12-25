import asyncio
import datetime as dt
import json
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


def test_languages_match():
    assert texts.FA.keys() == texts.EN.keys()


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
    starts = [logic.phase_starts_today({"start": "2026-01-01"}, D(2026, 1, 1) + dt.timedelta(days=i)) for i in range(28)]
    assert [s for s in starts if s] == ["period", "ovulation", "pms"]


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_web_and_bot_agree():
    """The app and the bot must show the same dates and the same names."""
    js = """
    const {pathToFileURL}=await import("node:url"),b=pathToFileURL(process.argv[1]+"/web/js/").href;
    const d=await import(b+"dates.js"),x=await import(b+"data.js"),out={o:[],c:[]};
    for(let i=0;i<40000;i+=37){const s=d.fromNum(-14000+i);for(const cal of["g","j"])out.o.push([s,cal,d.nextOccurrence({date:s,cal},"2027-03-01"),d.toJalali(s)])}
    for(let len=21;len<46;len++)for(let i=0;i<50;i++){const s=d.fromNum(20600+i),p=d.cyclePhase({start:"2026-05-01",len},s);out.c.push([len,s,[p.day,p.len,p.key]])}
    out.l=Object.fromEntries([...x.MOODS,...x.ACTS].map(r=>[r[0],[r[2],r[3]]]));
    console.log(JSON.stringify(out))"""
    r = json.loads(subprocess.run(["node", "--input-type=module", "-e", js, str(ROOT)],
                                  capture_output=True, text=True, check=True).stdout)
    for s, cal, nxt, jal in r["o"]:
        assert logic.next_occurrence({"date": s, "cal": cal}, D(2027, 3, 1)).isoformat() == nxt, (s, cal)
        assert list(logic.to_jalali(D.fromisoformat(s))) == jal
    for length, s, p in r["c"]:
        assert list(logic.cycle_phase({"start": "2026-05-01", "len": length}, D.fromisoformat(s))) == p
    assert {k: list(v) for k, v in texts.LABELS.items()} == r["l"]


def test_bad_rows_do_not_stop_reminders():
    ms = [{"tg_id": 1, "lang": "fa", "name": "علی"}, {"tg_id": 2, "lang": "en", "name": "Sara"}]
    rows = [{"coll": "events", "id": "x", "data": {"title": "no date"}, "members": ms},
            {"coll": "events", "id": "bday_1", "data": {"date": "2000-01-02", "title": ""}, "members": ms},
            {"coll": "cycle", "id": "2", "data": {"start": "2026-01-01"}, "members": ms}]
    got = [(i, plain(text)) for i, text in bot.reminder_messages(rows, D(2026, 1, 1))]
    assert [g[0] for g in got] == [1, 2, 1]
    assert "تولد علی" in got[0][1] and "علی's birthday is tomorrow" in got[1][1] and "Sara" in got[2][1]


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


def test_whole_bot_flow(rpc, monkeypatch):
    from conftest import init_data
    from db import DB
    from devserver import serve
    server = serve()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(bot, "APP_URL", "https://x.test")
    monkeypatch.setattr(bot, "now", lambda: dt.datetime(2026, 1, 1, 21, tzinfo=bot.TZ))

    async def go():
        db, b = DB(f"http://127.0.0.1:{server.server_address[1]}", "service"), FakeBot()
        c = NS(bot=b, bot_data={"db": db}, user_data={}, args=[])

        def said(tg_id, text=""):
            async def reply(t, **kw):
                b.sent.append((tg_id, plain(t)))
            return NS(effective_user=NS(id=tg_id, first_name=f"U{tg_id}"), message=NS(text=text, reply_text=reply))

        await bot.start(said(1), c)
        code = b.sent[0][1].split("start=")[1]
        b.sent.clear()
        c.args = [code]
        await bot.start(said(2), c)
        assert (1, "💞 U2 به تو وصل شد!") in b.sent and (2, "💞 به U1 وصل شدی!") in b.sent

        def put(coll, id, **data):
            rpc("app_put", p_init=init_data(1), p_coll=coll, p_id=id, p_data=data)
        put("status", "1", emoji="🥰", label="inlove", act="My own {thing}")
        put("snap", "s", img="data:image/jpeg;base64,aGk=", text="hi")
        put("note", "1", text="با {آکولاد}")
        b.sent.clear()
        b.fail = {2: NetworkError("down")}
        await bot.deliver(c)
        assert len(rpc("bot_outbox")) == 2   # both text messages wait, the photo went out
        b.fail = {}
        await bot.deliver(c)
        assert b.sent == [(2, b"hi", "📸 از طرف U1\nhi"), (2, "🥰 حال U1: عاشق · My own {thing}"), (2, "📝 U1 برات نوشته:\nبا {آکولاد}")]

        b.sent.clear()
        b.fail = {1: Forbidden("blocked")}   # one person blocking the bot must not affect the other
        await bot.daily(c)
        await bot.daily(c)
        assert [s[0] for s in b.sent] == [2]
        b.fail = {}
        b.sent.clear()
        await bot.answer(said(1, "x" * 4096), c)
        await bot.answer(said(2, "y" * 4096), c)
        assert len(b.sent) == 7 and all(len(s[1]) <= 4096 for s in b.sent)
        await db.close()
    asyncio.run(go())
    server.shutdown()
