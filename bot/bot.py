import asyncio
import base64
import datetime as dt
import hashlib
import hmac
import json
import logging
import os
import re
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from dotenv import load_dotenv
from pywebpush import WebPushException, webpush
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, MenuButtonWebApp, Update, WebAppInfo
from telegram.error import BadRequest, Forbidden, TelegramError
from telegram.ext import Application, CallbackQueryHandler, CommandHandler, ContextTypes, MessageHandler, filters

from db import DB
from logic import cycle_phase, next_occurrence, phase_starts_today, pregnancy_week, to_jalali
from texts import TEXTS, label, pick, t

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # its INFO lines contain the bot token
log = logging.getLogger("bot")

PAGES = {"chat": "chat", "diary": "diary", "events": "events", "reply": "circle", "letter": "letters", "letteropen": "letters", "quiz": "quiz", "game": "games", "wish": "lists", "month": "recap", "question": "home"}  # the page that a web notification opens
LINK = "g_"  # start parameter of an account link code
REQUIRED = ("BOT_TOKEN", "APP_URL", "SUPABASE_URL", "SUPABASE_SERVICE_KEY")
QUESTION_HOUR = int(os.getenv("QUESTION_HOUR") or 20)
REMINDER_HOUR = int(os.getenv("REMINDER_HOUR") or 9)
DEFAULT_LANG = os.getenv("DEFAULT_LANG") or "en"
APP_URL = (os.getenv("APP_URL") or "").rstrip("/")
ADMIN = int(os.getenv("ADMIN_TG_ID") or 0)  # who receives the reports; without one the women's circles stay closed
# What a tap can say. web/js/data.js has the same lists.
NEEDS = {"sweet": "🍫", "hug": "🫂", "space": "🌿", "listen": "👂", "gentle": "🤍", "pain": "💊", "hungry": "🍜", "warm": "🔥", "call": "📞", "here": "💞"}
REPLIES = {"ok": "👌", "coming": "🏃", "buying": "🛍️", "hugs": "🫂", "later": "⏳"}
MOODS = {"loved": "😍", "happy": "😊", "calm": "😌", "missing": "🥺", "tired": "😴", "meh": "😑", "sad": "😢", "anxious": "😰", "annoyed": "😤", "angry": "😡", "sick": "🤒", "hungry": "🤤"}
MODERATE = {"keep": "✅ Keep", "remove": "🗑 Remove", "ban": "⛔ Ban the author"}


def lang_of(row):
    return pick(row.get("lang"), DEFAULT_LANG)


def open_button(lang):
    return InlineKeyboardMarkup([[InlineKeyboardButton(t(lang, "open"), web_app=WebAppInfo(APP_URL))]])


def grid(items, columns=2):
    """Buttons from (text, callback data)."""
    b = [InlineKeyboardButton(text, callback_data=data) for text, data in items]
    return InlineKeyboardMarkup([b[i:i + columns] for i in range(0, len(b), columns)])


def home_buttons(lang):
    quick = grid([(f"😊 {t(lang, 'share')}", "x_moods"), (f"🥺 {t(lang, 'missT')}", "x_miss"), (f"🙋 {t(lang, 'needT')}", "x_needs")], 1)
    return InlineKeyboardMarkup(open_button(lang).inline_keyboard + quick.inline_keyboard)


def mood_buttons(lang):
    return grid([(f"{e} {label(lang, k)}", f"x_mood_{k}") for k, e in MOODS.items()], 3)


def need_buttons(lang):
    return grid([(f"{e} {label(lang, 'k_' + k)}", f"x_need_{k}") for k, e in NEEDS.items()])


def reply_buttons(lang, need, kind):
    fits = ["hugs", "ok"] if kind == "here" else ["ok"] if kind == "space" else ["coming", "hugs", "ok", "later"] if kind in ("hug", "listen", "gentle", "call") else ["buying", "coming", "ok", "later"]
    return grid([(f"{REPLIES[r]} {label(lang, 'a_' + r)}", f"x_re_{need}_{r}") for r in fits])


def day_text(lang, day):
    """A date as the reader writes it."""
    d = dt.date.fromisoformat(day)
    return "{}/{}/{}".format(*to_jalali(d)) if lang == "fa" else d.strftime({"de": "%d.%m.%Y", "ru": "%d.%m.%Y", "tr": "%d.%m.%Y"}.get(lang, "%Y-%m-%d"))


GROUPS = {"pain": "cramps head back breast", "tummy": "bloat nausea crave", "tired": "tired sleep heavy", "mood": "sensitive cry irrit", "good": "energy glow calm"}


def symptom_tip(lang, sym):
    """One way to help, for the first symptom that has one."""
    return label(lang, "z_" + next((g for s in sym for g, names in GROUPS.items() if str(s)[2:] in names.split()), "other"))


def symptom_names(lang, sym):
    return ", ".join(label(lang, s) for s in sym)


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
    await send(c.bot, chat_id, t(lang, "ready", name=r["name"]), reply_markup=home_buttons(lang))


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


async def quick(u: Update, c: ContextTypes.DEFAULT_TYPE):
    """/mood, /need and /miss."""
    what = u.message.text.split()[0].split("@")[0][1:]
    lang = pick(u.effective_user.language_code, DEFAULT_LANG)
    if what == "miss":
        return await act(c, u.effective_user, "miss")
    await send(c.bot, u.effective_user.id, t(lang, "pickMood" if what == "mood" else "needT"), reply_markup=(mood_buttons if what == "mood" else need_buttons)(lang))


async def act(c, user, kind, a="", b=""):
    r = await c.bot_data["db"].rpc("bot_act", p_tg=user.id, p_kind=kind, p_a=a, p_b=b)
    lang = r.get("lang") or pick(user.language_code, DEFAULT_LANG)
    text = {"done": "done", "partner": "needPartner", "limit": "tooMany", "gone": "gone"}.get(r["status"], "login")
    await send(c.bot, user.id, t(lang, text), reply_markup=open_button(lang) if text == "login" else None)


async def tap(u: Update, c: ContextTypes.DEFAULT_TYPE):
    q, user = u.callback_query, u.effective_user
    await q.answer()
    lang = pick(user.language_code, DEFAULT_LANG)
    kind, _, rest = q.data[2:].partition("_")
    if kind in ("moods", "needs"):
        return await send(c.bot, user.id, t(lang, "pickMood" if kind == "moods" else "needT"), reply_markup=(mood_buttons if kind == "moods" else need_buttons)(lang))
    if kind in ("re", "pill"):  # these are answered once
        try:
            await q.edit_message_reply_markup(None)
        except TelegramError:
            pass
    if kind == "mood" and rest in MOODS:
        await act(c, user, kind, MOODS[rest], rest)
    elif kind == "re":
        await act(c, user, kind, *rest.rsplit("_", 1))
    elif kind in ("miss", "need", "pill"):
        await act(c, user, kind, rest)


async def answer(u: Update, c: ContextTypes.DEFAULT_TYPE):
    """A text message is the answer to today's question. The partner hears of it through the outbox."""
    user = u.effective_user
    r = await c.bot_data["db"].rpc("bot_answer", p_tg=user.id, p_text=u.message.text)
    lang = r.get("lang") or pick(user.language_code, DEFAULT_LANG)
    if r["status"] == "both":
        await send(c.bot, user.id, t(lang, "answers") + f"\n\n{r['name']}: {r['text']}")
    else:
        await send(c.bot, user.id, t(lang, r["status"]), reply_markup=open_button(lang) if r["status"] == "none" else None)


def outbox_text(lang, row):
    d, kind = row["data"], row["kind"]
    s = {k: str(v) if v is not None else "" for k, v in d.items()}
    if kind == "status":
        act = label(lang, d.get("act"))
        text = t(lang, kind, name=row["name"], emoji=s.get("emoji", ""), label=label(lang, d.get("label")),
                 act=f" · {act}" if act else "")
        return f"{text}\n{s['say']}" if s.get("say") else text
    if kind in ("need", "needre"):
        what = s.get("text") or f"{NEEDS.get(d['k'], '')} {label(lang, 'k_' + d['k'])}"
        if kind == "needre":
            return t(lang, kind, name=row["name"], re=f"{REPLIES.get(d['re'], '')} {label(lang, 'a_' + d['re'])}") + f"\n↩️ {what}"
        return t(lang, kind, name=row["name"], need=what) + "\n\n" + label(lang, "kt_" + d["k"])
    if kind == "body":
        return t(lang, kind, name=row["name"], sym=symptom_names(lang, d["sym"])) + "\n\n" + symptom_tip(lang, d["sym"])
    if kind == "letter":
        return t(lang, kind, name=row["name"], open=day_text(lang, d["open"]))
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
                more = {"reply_markup": reply_buttons(lang, row["data"]["id"], row["data"]["k"])} if row["kind"] == "need" else {}
                done = await send(c.bot, row["tg_id"], text, photo, **more)
        except Exception:  # one malformed row must not block the queue
            log.exception("dropping outbox row %s", row["id"])
            done = True
        if done:
            await db.rpc("bot_ack", p_id=row["id"])


async def deliver_push(c: ContextTypes.DEFAULT_TYPE):
    await deliver(c, "push")  # a job of its own: trouble with Telegram must not hold back the web app


def morning(lang, name, d, today):
    """The partner's day in a few lines, or None when there is nothing to tell."""
    lines, tip, cycle, mood, sym = [], None, d.get("cycle") or {}, d.get("mood") or {}, d.get("sym") or []
    if cycle.get("mode") == "preg" and cycle.get("due"):
        lines.append("🤰 " + t(lang, "weekOf", n=pregnancy_week(cycle["due"], today)))
        tip = label(lang, "pregHelp")
    elif cycle.get("start"):
        day, length, key = cycle_phase(cycle, today)
        lines.append(f"🌙 {label(lang, key)} · {t(lang, 'dayOf', a=day, b=length)}")
        tip = label(lang, key + "Help")
        if news := phase_starts_today(cycle, today):
            lines.append(t(lang, news, name=name))
    if mood.get("label"):
        lines.append(f"{mood.get('emoji') or ''} {label(lang, mood['label'])}")
    if sym:
        lines.append("💗 " + symptom_names(lang, sym))
        tip = symptom_tip(lang, sym)
    if lines:
        return "\n".join([t(lang, "morning", name=name), *lines] + ([f"\n💡 {tip}"] if tip else []))


def reminder_messages(rows):
    """(row, kind, text) for every reminder that is due on the reader's own day."""
    for r in rows:
        d, lang = r["data"], lang_of(r)
        try:
            today = dt.date.fromisoformat(r["day"])
            if r["coll"] == "events":
                o = next_occurrence(d, today)
                n = (o - today).days if o else None
                if n in (0, 1, 7):
                    title = t(lang, "bday", name=r["owner"]) if r["owner"] else d["title"]
                    yield r, "events", t(lang, f"in{n}", icon=d.get("icon") or "🎂", title=title)
            elif r["coll"] == "letter":
                yield r, "letteropen", t(lang, "letteropen", name=r["owner"])
            elif r["coll"] == "month":
                yield r, "month", t(lang, "month")
            elif r["coll"] == "morning":
                if text := morning(lang, r["owner"], d, today):
                    yield r, "morning", text
            elif d.get("start"):
                key = phase_starts_today(d, today)
                if key and r.get("own"):
                    key = {"near": "near_me", "period": "period_me"}.get(key)
                if key:
                    yield r, "cycle", t(lang, key, name=r["owner"])
        except (KeyError, ValueError, TypeError) as e:
            log.warning("skipping bad %s row: %s", r["coll"], e)


async def daily(c: ContextTypes.DEFAULT_TYPE):
    """Runs every few minutes. The database hands out each person's day once, at their own local time."""
    db = c.bot_data["db"]
    while (rows := await db.rpc("bot_reminders", p_hour=REMINDER_HOUR)) is not None:
        for r, kind, text in reminder_messages(rows):
            if r["tg_id"]:
                await send(c.bot, r["tg_id"], text)
            await push(c, r["subs"], lang_of(r), kind, text)
    for m in await db.rpc("bot_question", p_hour=QUESTION_HOUR):
        lang = lang_of(m)
        q = TEXTS[lang]["questions"][m["q"]]
        if m["tg_id"]:
            await send(c.bot, m["tg_id"], t(lang, "question", q=q))
        await push(c, m["subs"], lang, "question", t(lang, "ask", q=q))


async def pills(c: ContextTypes.DEFAULT_TYPE):
    """The text never says what the reminder is for: other people see screens too."""
    for m in await c.bot_data["db"].rpc("bot_pills"):
        lang = lang_of(m)
        if m["tg_id"]:
            await send(c.bot, m["tg_id"], t(lang, "pill"), reply_markup=grid([("✅", "x_pill")]))
        await push(c, m["subs"], lang, "pill", t(lang, "pill"))


async def reports(c: ContextTypes.DEFAULT_TYPE):
    """Sends reported posts to the moderator."""
    for r in await c.bot_data["db"].rpc("bot_reports"):
        buttons = InlineKeyboardMarkup([[InlineKeyboardButton(label, callback_data=f"m_{k}_{r['post']}")] for k, label in MODERATE.items()])
        await send(c.bot, ADMIN, f"🚩 {r['reasons']}{' (hidden)' if r['hidden'] else ''}\n{r['handle']}:\n\n{r['text']}", reply_markup=buttons)


async def moderate(u: Update, c: ContextTypes.DEFAULT_TYPE):
    q = u.callback_query
    if not ADMIN or u.effective_user.id != ADMIN:
        return await q.answer()
    _, action, post = q.data.split("_")
    done = await c.bot_data["db"].rpc("bot_moderate", p_post=int(post), p_action=action)
    await q.answer(MODERATE[action] if done else "Already gone")
    try:
        await q.edit_message_reply_markup(None)
    except TelegramError:
        pass


async def spicy(u: Update, c: ContextTypes.DEFAULT_TYPE):
    """/spicy, /spicy on, /spicy off, /spicy block IR SA, /spicy allow IR: the owner's switch of the 18+ cards."""
    if not ADMIN or u.effective_user.id != ADMIN:
        return
    db, (action, *codes) = c.bot_data["db"], [a.lower() for a in c.args] or [""]
    codes = {x.upper() for x in codes if re.fullmatch("[a-z]{2}", x)}
    s = await db.rpc("bot_spicy", **({"p_on": action == "on"} if action in ("on", "off") else {}))
    if action in ("block", "allow") and codes:
        now = set(s["block"].split())
        s = await db.rpc("bot_spicy", p_block=" ".join(sorted(now | codes if action == "block" else now - codes)))
    await send(c.bot, ADMIN, f"🔥 18+ cards: {'ON' if s['on'] else 'OFF'}\nBlocked countries: {s['block'] or '-'}\n\n/spicy on\n/spicy off\n/spicy block IR SA\n/spicy allow IR")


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
    await db.rpc("bot_setup", p_secret=secret, p_username=app.bot.username, p_community=bool(ADMIN))
    for lang in TEXTS:  # the menu of commands, in each person's own language
        try:
            await app.bot.set_my_commands([("need", t(lang, "needT")), ("mood", t(lang, "share")), ("miss", t(lang, "missT"))], language_code=lang)
        except TelegramError as e:
            log.warning("commands: %s", e)
    await db.rpc("bot_spicy", p_cards=json.loads((Path(__file__).parent / "spicy.json").read_text("utf-8")))  # the switch stays as it is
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
    app.add_handler(CommandHandler(["mood", "need", "miss"], quick, filters=private & filters.UpdateType.MESSAGE))
    app.add_handler(CommandHandler("spicy", spicy, filters=private & filters.UpdateType.MESSAGE))
    app.add_handler(CallbackQueryHandler(tap, pattern="^x_"))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND & private & filters.UpdateType.MESSAGE, answer))
    app.add_handler(CallbackQueryHandler(link, pattern=f"^{LINK}"))
    app.add_handler(CallbackQueryHandler(moderate, pattern=r"^m_(keep|remove|ban)_\d+$"))
    app.add_error_handler(on_error)
    app.job_queue.run_repeating(deliver, interval=4, first=3)
    app.job_queue.run_repeating(deliver_push, interval=4, first=5)
    app.job_queue.run_repeating(daily, interval=300, first=10)
    app.job_queue.run_repeating(pills, interval=60, first=20)
    if ADMIN:
        app.job_queue.run_repeating(reports, interval=30, first=15)
    app.run_polling(allowed_updates=["message", "callback_query"])


if __name__ == "__main__":
    main()
