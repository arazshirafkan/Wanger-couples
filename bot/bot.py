import os, secrets, datetime as dt, logging
from zoneinfo import ZoneInfo
from supabase import create_client
from telegram import Update, WebAppInfo, MenuButtonWebApp, InlineKeyboardButton as B, InlineKeyboardMarkup as M
from telegram.ext import Application, CommandHandler, MessageHandler, ContextTypes, filters

logging.basicConfig(level=logging.INFO)
E = os.environ
TZ = ZoneInfo(E.get("TZ_NAME", "Asia/Tehran"))
sb = create_client(E["SUPABASE_URL"], E["SUPABASE_SERVICE_KEY"])
now = lambda: dt.datetime.now(TZ)

QUESTIONS = [
    "امروز چه چیزی باعث شد به من فکر کنی؟", "یه خاطره‌ی خوب از اولین دیدارمون رو تعریف کن.",
    "اگه فردا یه روز کامل با هم آزاد بودیم، چی‌کار می‌کردیم؟", "چه چیزی از من هست که هیچ‌وقت بهم نگفتی دوستش داری؟",
    "یه رؤیای مشترک که دوست داری با هم بهش برسیم چیه؟", "بهترین هدیه‌ای که تا حالا گرفتی چی بوده؟",
    "چه آهنگی منو یاد تو میندازه؟", "یه عادت کوچیک من که دوستش داری؟",
    "اگه می‌تونستیم فوری بریم یه شهر، کجا می‌رفتیم؟", "امروز از چی بیشتر خسته شدی و چه کمکی ازم می‌خوای؟",
    "یه چیز جدید که دوست داری با هم امتحان کنیم؟", "بهترین لحظه‌ی هفته‌ی گذشته‌ات چی بود؟",
    "چه چیزی تو رابطه‌مون بیشتر بهش افتخار می‌کنی؟", "یه جمله‌ی عاشقانه برای امروزم بگو.",
]
PHASES = [
    (5, "🩸 پریود", "ممکنه خسته یا دردناک باشه. یه نوشیدنی گرم و یه پیام مهربون کمک می‌کنه."),
    (13, "🌱 فولیکولار", "انرژی‌اش داره بالا میره؛ وقت خوبیه برای برنامه‌ریزی با هم."),
    (16, "✨ تخمک‌گذاری", "معمولاً اجتماعی‌تر و پرانرژیه."),
]


def phase(c):
    L = int(c.get("len") or 28)
    d = (now().date() - dt.date.fromisoformat(c["start"])).days
    day = d % L + 1
    for end, name, tip in PHASES:
        if day <= end:
            return day, L, name, tip
    if day <= L - 5:
        return day, L, "🌙 لوتئال", "انرژی ممکنه کمتر بشه؛ آرام و مهربون باش."
    return day, L, "🍫 PMS", "حال‌وهواش ممکنه نوسان داشته باشه. صبر، خوراکی و بغل کمک می‌کنه."


def member(tg_id):
    r = sb.table("members").select("*").eq("tg_id", tg_id).execute().data
    return r[0] if r else None


def members_of(couple):
    return sb.table("members").select("*").eq("couple", couple).execute().data


def dname(m):
    r = sb.table("docs").select("data").eq("couple", m["couple"]).eq("coll", "meta").eq("id", "u" + str(m["tg_id"])).execute().data
    d = r[0]["data"] if r else {}
    return d.get("nick") or d.get("name") or m["name"]


def other(couple, tg_id):
    return next((m for m in members_of(couple) if m["tg_id"] != int(tg_id)), None)


def app_markup(code):
    return M([[B("💞 باز کردن اپ", web_app=WebAppInfo(f"{E['APP_URL']}?c={code}"))]])


async def start(u: Update, c: ContextTypes.DEFAULT_TYPE):
    user, row = u.effective_user, member(u.effective_user.id)
    if c.args and not row:
        code = c.args[0]
        ms = members_of(code)
        if not ms or len(ms) >= 2:
            return await u.message.reply_text("کد دعوت معتبر نیست یا این زوج کامل شده.")
        sb.table("members").insert({"tg_id": user.id, "couple": code, "name": user.first_name}).execute()
        await c.bot.send_message(ms[0]["tg_id"], f"💞 {user.first_name} به شما وصل شد!")
        row = member(user.id)
    elif not row:
        code = secrets.token_urlsafe(12)
        sb.table("members").insert({"tg_id": user.id, "couple": code, "name": user.first_name}).execute()
        row = member(user.id)
        link = f"https://t.me/{E['BOT_USERNAME']}?start={code}"
        await u.message.reply_text(f"این لینک رو فقط برای پارتنرت بفرست تا وصل بشید:\n{link}")
    await c.bot.set_chat_menu_button(chat_id=user.id, menu_button=MenuButtonWebApp("💞 اپ", WebAppInfo(f"{E['APP_URL']}?c={row['couple']}")))
    await u.message.reply_text("خوش اومدی! اپ رو از دکمه‌ی زیر باز کن.", reply_markup=app_markup(row["couple"]))


async def text(u: Update, c: ContextTypes.DEFAULT_TYPE):
    user, row = u.effective_user, member(u.effective_user.id)
    if not row:
        return
    day, cp = now().date().isoformat(), row["couple"]
    if not sb.table("questions_sent").select("q").eq("couple", cp).eq("day", day).execute().data:
        return
    got = sb.table("answers").select("*").eq("couple", cp).eq("day", day).execute().data
    if any(a["tg_id"] == user.id for a in got):
        return
    sb.table("answers").insert({"couple": cp, "day": day, "tg_id": user.id, "text": u.message.text}).execute()
    await u.message.reply_text("✅ جوابت ثبت شد. وقتی پارتنرت هم جواب بده نشونت می‌دم.")
    got = sb.table("answers").select("*").eq("couple", cp).eq("day", day).execute().data
    if len(got) >= 2:
        names = {m["tg_id"]: dname(m) for m in members_of(cp)}
        msg = "💬 جواب‌های امروز:\n\n" + "\n\n".join(f"{names.get(a['tg_id'], '؟')}: {a['text']}" for a in got)
        for m in members_of(cp):
            await c.bot.send_message(m["tg_id"], msg)


def couples():
    by = {}
    for m in sb.table("members").select("*").execute().data:
        by.setdefault(m["couple"], []).append(m)
    return {k: v for k, v in by.items() if len(v) == 2}


async def send_question(c: ContextTypes.DEFAULT_TYPE):
    day = now().date()
    q = QUESTIONS[day.toordinal() % len(QUESTIONS)]
    for cp, ms in couples().items():
        if sb.table("questions_sent").select("q").eq("couple", cp).eq("day", day.isoformat()).execute().data:
            continue
        sb.table("questions_sent").insert({"couple": cp, "day": day.isoformat(), "q": q}).execute()
        for m in ms:
            await c.bot.send_message(m["tg_id"], f"💌 سؤال امروز:\n\n{q}\n\nپیام بعدی‌ات جوابته. تا پارتنرت جواب نده، جوابت مخفی می‌مونه.")


async def reminders(c: ContextTypes.DEFAULT_TYPE):
    today = now().date()
    cps = couples()
    for r in sb.table("docs").select("couple,data").eq("coll", "events").execute().data:
        ms, e = cps.get(r["couple"]), r["data"]
        if not ms:
            continue
        d = dt.date.fromisoformat(e["date"])
        nxt = d.replace(year=today.year) if not (d.month == 2 and d.day == 29) else dt.date(today.year, 2, 28)
        if nxt < today:
            nxt = nxt.replace(year=today.year + 1)
        n = (nxt - today).days
        if n in (0, 1, 7):
            txt = {0: "امروزه!", 1: "فردا!", 7: "یک هفته دیگه."}[n]
            for m in ms:
                await c.bot.send_message(m["tg_id"], f"🗓️ {e.get('icon', '🎂')} {e['title']} {txt}")
    for r in sb.table("docs").select("couple,id,data").eq("coll", "cycle").execute().data:
        e, ms = r["data"], cps.get(r["couple"])
        if not ms or e.get("share") is False or not e.get("start"):
            continue
        day, L, name, tip = phase(e)
        if day in (1, 14, L - 4):
            for m in ms:
                if str(m["tg_id"]) != r["id"]:
                    await c.bot.send_message(m["tg_id"], f"{name}\n{tip}\n(تخمینی است، نه توصیه پزشکی)")


async def poll(c: ContextTypes.DEFAULT_TYPE):
    last = c.bot_data["last"]
    rows = sb.table("docs").select("couple,coll,id,data,updated_at").in_("coll", ["miss", "status"]).gt("updated_at", last).order("updated_at").execute().data
    for r in rows:
        c.bot_data["last"] = r["updated_at"]
        p = other(r["couple"], r["id"])
        me = member(int(r["id"]))
        if not p or not me:
            continue
        d = r["data"]
        if r["coll"] == "miss":
            t = c.bot_data.setdefault("miss_t", {})
            if (now().timestamp() - t.get(r["id"], 0)) < 300:
                continue
            t[r["id"]] = now().timestamp()
            await c.bot.send_message(p["tg_id"], f"🥺 {dname(me)} الان دلتنگته! (امروز {d.get('count', 1)} بار)")
        else:
            extra = f" · {d['act']}" if d.get("act") else ""
            note = f"\n📝 {d['note']}" if d.get("note") else ""
            await c.bot.send_message(p["tg_id"], f"{d.get('emoji', '')} {dname(me)}: {d.get('label', '')}{extra}{note}")


def main():
    app = Application.builder().token(E["BOT_TOKEN"]).build()
    app.bot_data["last"] = dt.datetime.now(dt.timezone.utc).isoformat()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, text))
    jq = app.job_queue
    jq.run_daily(send_question, dt.time(int(E.get("QUESTION_HOUR", 20)), 0, tzinfo=TZ))
    jq.run_daily(reminders, dt.time(int(E.get("REMINDER_HOUR", 9)), 0, tzinfo=TZ))
    jq.run_repeating(poll, interval=15, first=10)
    app.run_polling()


if __name__ == "__main__":
    main()
