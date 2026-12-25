import asyncio
import base64
import datetime as dt
import hashlib
import hmac
import json
import logging
import os
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from dotenv import load_dotenv
from pywebpush import WebPushException, webpush
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, MenuButtonWebApp, Update, WebAppInfo
from telegram.error import BadRequest, Forbidden, TelegramError
from telegram.ext import Application, CallbackQueryHandler, CommandHandler, ContextTypes, MessageHandler, filters

from db import DB
from logic import next_occurrence, phase_starts_today
from texts import QUESTIONS, TEXTS, label, pick, t

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # its INFO lines contain the bot token
log = logging.getLogger("bot")

PAGES = {"chat": "chat", "diary": "diary", "events": "events"}  # the page that a web notification opens
LINK = "g_"  # start parameter of an account link code
REQUIRED = ("BOT_TOKEN", "APP_URL", "SUPABASE_URL", "SUPABASE_SERVICE_KEY")
TZ = ZoneInfo(os.getenv("TZ_NAME") or "Asia/Tehran")
QUESTION_HOUR = int(os.getenv("QUESTION_HOUR") or 20)
REMINDER_HOUR = int(os.getenv("REMINDER_HOUR") or 9)
DEFAULT_LANG = os.getenv("DEFAULT_LANG") or "en"
APP_URL = (os.getenv("APP_URL") or "").rstrip("/")


def now():
    return dt.datetime.now(TZ)


def lang_of(row):
    return pick(row.get("lang"), DEFAULT_LANG)


def open_button(lang):
    return InlineKeyboardMarkup([[InlineKeyboardButton(t(lang, "open"), web_app=WebAppInfo(APP_URL))]])


async def send(bot, tg_id, text, photo=None, **kw):
    """Sends to one person. False means a temporary failure; someone who blocked the bot counts as done."""
    try:
        if photo:
            await bot.send_photo(tg_id, photo, caption=text[:1024], **kw)
        else:
            await bot.send_message(tg_id, text[:4096], **kw)
    except (Forbidden, BadRequest) as e:
        log.info("cannot message a user: %s", e)
    except TelegramError as e:
        log.warning("send failed, will retry if queued: %s", e)
        return False
    return True


async def push(c, subs, lang, kind, text):
    """Shows text as a notification of the web app in each of a person's browsers. False means a temporary failure."""
    done, data = True, json.dumps({"title": t(lang, "menu"), "body": text[:300], "tag": kind, "go": PAGES.get(kind, "home")}, ensure_ascii=False)
    for s in subs or []:
        try:
            await asyncio.to_thread(webpush, s, data, vapid_private_key=c.bot_data["vapid"], vapid_claims={"sub": APP_URL}, ttl=86400, timeout=15)
        except WebPushException as e:
            code = e.response.status_code if e.response is not None else 0
            if code in (404, 410):  # the browser withdrew it
                await c.bot_data["db"].rpc("bot_push_gone", p_endpoint=s["endpoint"])
            elif code == 429 or code >= 500:
                done = False
            else:
                log.warning("web push refused: HTTP %s", code)
        except OSError as e:  # requests' connection errors
            log.warning("web push failed, will retry if queued: %s", type(e).__name__)
            done = False
    return done


async def greet(c, chat_id, lang, r):
    """What a signed-in person sees after /start or after linking their account."""
    # Pairing first: a cosmetic failure below must not hide it.
    if r["status"] == "joined" and r["partner"]:
        await send(c.bot, r["partner"], t(lang_of({"lang": r["partner_lang"]}), "partner_joined", name=r["name"]))
    try:
        await c.bot.set_chat_menu_button(chat_id, MenuButtonWebApp(t(lang, "menu"), WebAppInfo(APP_URL)))
    except TelegramError as e:
        log.warning("menu button: %s", e)
    if r["status"] != "ready":
        await send(c.bot, chat_id, t(lang, r["status"], name=r["partner_name"]))
    if r["invite"]:
        await send(c.bot, chat_id, t(lang, "invite", link=f"https://t.me/{c.bot.username}?start={r['invite']}"))
    await send(c.bot, chat_id, t(lang, "ready", name=r["name"]), reply_markup=open_button(lang))


async def start(u: Update, c: ContextTypes.DEFAULT_TYPE):
    user, db, code = u.effective_user, c.bot_data["db"], c.args[0] if c.args else None
    lang = pick(user.language_code, DEFAULT_LANG)
    if code and code.startswith(LINK):  # back from Google sign-in
        email = await db.rpc("bot_link_info", p_code=code[len(LINK):])
        yes = InlineKeyboardMarkup([[InlineKeyboardButton(t(lang, "yes"), callback_data=code)]])
        # Ask first: otherwise someone could trick a person into linking to a stranger's account.
        await send(c.bot, user.id, t(lang, "confirm", email=email) if email else t(lang, "expired"),
                   reply_markup=yes if email else open_button(lang))
        return
    r = await db.rpc("bot_start", p_tg=user.id, p_code=code)
    if r["status"] == "login":
        await send(c.bot, user.id, t(lang, "login"), reply_markup=open_button(lang))
    else:
        await greet(c, user.id, r["lang"] or lang, r)


async def link(u: Update, c: ContextTypes.DEFAULT_TYPE):
    q, user = u.callback_query, u.effective_user
    await q.answer()
    lang = pick(user.language_code, DEFAULT_LANG)
    r = await c.bot_data["db"].rpc("bot_link", p_tg=user.id, p_code=q.data[len(LINK):], p_lang=lang)
    try:
        await q.edit_message_reply_markup(None)
    except TelegramError:
        pass
    if r["status"] == "expired":
        await send(c.bot, user.id, t(lang, "expired"), reply_markup=open_button(lang))
    else:
        await greet(c, user.id, r["lang"] or lang, r)


async def answer(u: Update, c: ContextTypes.DEFAULT_TYPE):
    since = (now().date() - dt.timedelta(days=1)).isoformat()  # last night's question can still be answered
    r = await c.bot_data["db"].rpc("bot_answer", p_tg=u.effective_user.id, p_text=u.message.text, p_since=since)
    if r["status"] != "both":
        lang = r.get("lang") or pick(u.effective_user.language_code, DEFAULT_LANG)
        await send(c.bot, u.effective_user.id, t(lang, r["status"]), reply_markup=open_button(lang) if r["status"] == "none" else None)
        return
    for m in r["answers"]:
        if not m["tg_id"]:
            continue
        # One message per answer: two long answers together would pass Telegram's length limit.
        await send(c.bot, m["tg_id"], t(lang_of(m), "answers"))
        for a in r["answers"]:
            await send(c.bot, m["tg_id"], f"{a['name']}: {a['text']}")


def outbox_text(lang, row):
    d, kind = row["data"], row["kind"]
    s = {k: str(v) if v is not None else "" for k, v in d.items()}
    if kind == "status":
        act = label(lang, d.get("act"))
        return t(lang, kind, name=row["name"], emoji=s.get("emoji", ""), label=label(lang, d.get("label")),
                 act=f" · {act}" if act else "")
    if kind == "chat" and d.get("type") != "text":
        s["text"] = t(lang, d["type"])
    text = t(lang, kind, **{"name": row["name"], "count": 1, "title": "", "text": "", "icon": "🎂", **s})
    return f"{text}\n{s['text']}" if kind == "snap" and s.get("text") else text


async def deliver(c: ContextTypes.DEFAULT_TYPE, via="tg"):
    """Sends what the app queued. A row is removed only after it was handled, so restarts lose nothing."""
    db = c.bot_data["db"]
    for row in await db.rpc("bot_outbox", p_via=via):
        try:
            lang = lang_of(row)
            text = outbox_text(lang, row)
            if via == "push":
                done = await push(c, row["subs"], lang, row["kind"], text)
            else:
                photo = base64.b64decode(row["img"].split(",", 1)[1]) if row.get("img") else None
                done = await send(c.bot, row["tg_id"], text, photo)
        except Exception:  # one malformed row must not block the queue
            log.exception("dropping outbox row %s", row["id"])
            done = True
        if done:
            await db.rpc("bot_ack", p_id=row["id"])


async def deliver_push(c: ContextTypes.DEFAULT_TYPE):
    await deliver(c, "push")  # a job of its own: trouble with Telegram must not hold back the web app


def reminder_messages(rows, today):
    """(row, kind, text) for every reminder due today."""
    for r in rows:
        d, lang = r["data"], lang_of(r)
        try:
            if r["coll"] == "events":
                o = next_occurrence(d, today)
                n = (o - today).days if o else None
                if n in (0, 1, 7):
                    title = t(lang, "bday", name=r["owner"]) if r["owner"] else d["title"]
                    yield r, "events", t(lang, f"in{n}", icon=d.get("icon") or "🎂", title=title)
            elif d.get("start"):
                key = phase_starts_today(d, today)
                if key and r.get("own"):
                    key = {"near": "near_me", "period": "period_me"}.get(key)
                if key:
                    yield r, "cycle", t(lang, key, name=r["owner"])
        except (KeyError, ValueError, TypeError) as e:
            log.warning("skipping bad %s row: %s", r["coll"], e)


async def daily(c: ContextTypes.DEFAULT_TYPE):
    """Runs every few minutes; the database hands each day's work out once, so restarts neither skip nor repeat."""
    db, at = c.bot_data["db"], now()
    today = at.date()
    if at.hour >= REMINDER_HOUR:
        for r, kind, text in reminder_messages(await db.rpc("bot_reminders", p_day=today.isoformat()) or [], today):
            if r["tg_id"]:
                await send(c.bot, r["tg_id"], text)
            await push(c, r["subs"], lang_of(r), kind, text)
    if at.hour >= QUESTION_HOUR:
        i = today.toordinal() % QUESTIONS
        for m in await db.rpc("bot_question", p_day=today.isoformat(), p_q=i):
            await send(c.bot, m["tg_id"], t(lang_of(m), "question", q=TEXTS[lang_of(m)]["questions"][i]))


async def on_error(update, c: ContextTypes.DEFAULT_TYPE):
    log.error("unhandled error", exc_info=c.error)


def vapid_keys():
    """A new (private, public) key pair for web push, both in base64url."""
    k = ec.generate_private_key(ec.SECP256R1())
    raw = (k.private_numbers().private_value.to_bytes(32, "big"),
           k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
    return [base64.urlsafe_b64encode(b).decode().rstrip("=") for b in raw]


async def setup(app: Application):
    db = app.bot_data["db"] = DB(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    # The database verifies Mini App users with this derived key. It cannot control the bot.
    secret = hmac.new(b"WebAppData", os.environ["BOT_TOKEN"].encode(), hashlib.sha256).hexdigest()
    await db.rpc("bot_setup", p_secret=secret, p_username=app.bot.username)
    private, public = vapid_keys()
    app.bot_data["vapid"] = await db.rpc("bot_vapid", p_private=private, p_public=public)  # the stored pair, if there is one


async def shutdown(app: Application):
    if "db" in app.bot_data:
        await app.bot_data["db"].close()


def main():
    missing = [k for k in REQUIRED if not os.getenv(k)]
    if missing:
        raise SystemExit("Missing environment variables: " + ", ".join(missing))
    app = Application.builder().token(os.environ["BOT_TOKEN"]).post_init(setup).post_shutdown(shutdown).build()
    private = filters.ChatType.PRIVATE
    app.add_handler(CommandHandler(["start", "invite"], start, filters=private & filters.UpdateType.MESSAGE))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND & private & filters.UpdateType.MESSAGE, answer))
    app.add_handler(CallbackQueryHandler(link, pattern=f"^{LINK}"))
    app.add_error_handler(on_error)
    app.job_queue.run_repeating(deliver, interval=4, first=3)
    app.job_queue.run_repeating(deliver_push, interval=4, first=5)
    app.job_queue.run_repeating(daily, interval=300, first=10)
    app.run_polling(allowed_updates=["message", "callback_query"])


if __name__ == "__main__":
    main()
