"""Secure bot (v2): pairing, single-use invites, leave, neutral notifications."""
import asyncio, datetime as dt, hashlib, logging, os, secrets, time
from zoneinfo import ZoneInfo
import jdatetime
from supabase import create_client
from telegram import Update, WebAppInfo, MenuButtonWebApp, InlineKeyboardButton as B, InlineKeyboardMarkup as M
from telegram.ext import Application, CommandHandler, CallbackQueryHandler, ContextTypes, filters

logging.basicConfig(level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)  # httpx INFO lines contain the bot token in the URL
log = logging.getLogger("bot")
E = os.environ
sb = create_client(E["SUPABASE_URL"], E["SUPABASE_SERVICE_KEY"])
TEXTS = {"miss": "یکی دلتنگته 🥺 اپ رو باز کن.", "question": "سؤال امروز آماده‌ست 💌", "reminder": "یه یادآوری داری. اپ رو باز کن.",
         "joined": "💞 پارتنرت وصل شد. اگه این فرد رو نمی‌شناسی /leave رو بزن.",
         "left": "یک تغییر در زوج شما انجام شد. اپ رو باز کن.",
         "update": "یک به‌روزرسانی جدید داری. اپ رو باز کن."}

run = asyncio.to_thread                       # supabase client is blocking
q = lambda x: x.execute().data
digest = lambda t: hashlib.sha256(t.encode()).hexdigest()
hits = {}


def limited(uid, n=5, per=60):
    now = time.time()
    hits[uid] = [t for t in hits.get(uid, []) if now - t < per] + [now]
    return len(hits[uid]) > n


def ensure_user(u):
    """Return our auth user id, creating it the same way the tg-auth Edge Function does."""
    found = q(sb.table("profiles").select("id").eq("tg_id", u.id))
    if found:
        return found[0]["id"]
    email = f"tg_{u.id}@telegram.invalid"
    try:
        sb.auth.admin.create_user({"email": email, "email_confirm": True, "app_metadata": {"tg_id": u.id}})
    except Exception:
        pass  # already exists; verified just below
    user = sb.auth.admin.generate_link({"type": "magiclink", "email": email}).user
    if (user.app_metadata or {}).get("tg_id") != u.id:
        raise RuntimeError("account_conflict")
    q(sb.table("profiles").upsert({"id": user.id, "tg_id": u.id, "display_name": u.first_name[:60]},
                                  on_conflict="id", ignore_duplicates=True))
    return user.id


def membership(uid):
    r = q(sb.table("couple_members").select("couple_id").eq("user_id", uid).is_("left_at", "null"))
    return r[0]["couple_id"] if r else None


def members(couple):
    return [m["user_id"] for m in q(sb.table("couple_members").select("user_id").eq("couple_id", couple).is_("left_at", "null"))]


def notify(uid, kind, key):
    q(sb.table("notifications_outbox").upsert({"user_id": uid, "kind": kind, "dedupe_key": key},
                                              on_conflict="dedupe_key", ignore_duplicates=True))


def inviter_name(token):
    r = q(sb.table("invitations").select("created_by,expires_at,used_at,revoked_at").eq("token_hash", digest(token)))
    if not r or r[0]["used_at"] or r[0]["revoked_at"] or dt.datetime.fromisoformat(r[0]["expires_at"]) < dt.datetime.now(dt.timezone.utc):
        return None
    p = q(sb.table("profiles").select("display_name").eq("id", r[0]["created_by"]))
    return (p and p[0]["display_name"]) or "بدون نام"


async def start(up: Update, c: ContextTypes.DEFAULT_TYPE):
    u, msg = up.effective_user, up.effective_message
    if limited(u.id):
        return await msg.reply_text("کمی صبر کن و دوباره امتحان کن.")
    await run(ensure_user, u)
    await c.bot.set_chat_menu_button(chat_id=u.id, menu_button=MenuButtonWebApp("💞 اپ", WebAppInfo(E["APP_URL"])))
    if not c.args:
        return await msg.reply_text("خوش اومدی. برای دعوت پارتنرت /invite رو بزن. اپ از دکمه‌ی منو باز می‌شه.")
    name = await run(inviter_name, c.args[0])
    if not name:
        return await msg.reply_text("این دعوت معتبر نیست. یه لینک جدید بخواه.")
    c.user_data["invite"] = c.args[0]
    await msg.reply_text(f"«{name}» تو رو دعوت کرده. فقط اگه می‌شناسیش قبول کن.",
                         reply_markup=M([[B("قبول", callback_data="join"), B("رد", callback_data="no")]]))


async def invite(up: Update, c: ContextTypes.DEFAULT_TYPE):
    u, msg = up.effective_user, up.effective_message
    if limited(u.id):
        return await msg.reply_text("کمی صبر کن و دوباره امتحان کن.")
    uid = await run(ensure_user, u)
    couple = await run(membership, uid) or await run(lambda: q(sb.rpc("create_couple", {"p_user": uid})))
    if len(await run(members, couple)) >= 2:
        return await msg.reply_text("زوج شما کامله.")
    if (await run(lambda: q(sb.table("couples").select("closed_at").eq("id", couple))))[0]["closed_at"]:
        return await msg.reply_text("این زوج بسته شده. اول /leave رو بزن، بعد دوباره /invite.")
    token = secrets.token_urlsafe(24)
    await run(lambda: q(sb.rpc("create_invitation", {"p_user": uid, "p_hash": digest(token)})))
    await msg.reply_text(f"فقط برای پارتنرت بفرست (۴۸ ساعت، یک‌بارمصرف؛ لینک قبلی باطل شد):\nhttps://t.me/{E['BOT_USERNAME']}?start={token}",
                         disable_web_page_preview=True)


async def leave(up: Update, c: ContextTypes.DEFAULT_TYPE):
    await up.effective_message.reply_text(
        "از زوج خارج می‌شی؟ داده‌های خصوصی‌ات مال خودت می‌مونه و دسترسی به داده‌های مشترک قطع می‌شه.",
        reply_markup=M([[B("بله، خارج شو", callback_data="leave"), B("انصراف", callback_data="no")]]))


async def delete_account(up: Update, c: ContextTypes.DEFAULT_TYPE):
    await up.effective_message.reply_text(
        "حساب و داده‌های خصوصی‌ات برای همیشه پاک می‌شه. خاطرات و رویدادهای مشترک بدون اسم تو برای پارتنرت می‌مونه.",
        reply_markup=M([[B("بله، برای همیشه حذف کن", callback_data="delete"), B("انصراف", callback_data="no")]]))


async def button(up: Update, c: ContextTypes.DEFAULT_TYPE):
    cb = up.callback_query
    await cb.answer()
    if cb.message.chat.type != "private":
        return
    uid = await run(ensure_user, cb.from_user)
    if cb.data == "join":
        token = c.user_data.pop("invite", None)
        if not token:
            return await cb.edit_message_text("دوباره روی لینک دعوت بزن.")
        try:
            couple = await run(lambda: q(sb.rpc("join_couple", {"p_user": uid, "p_hash": digest(token)})))
        except Exception as ex:
            why = "اول باید /leave بزنی." if "already_in_couple" in str(ex) else "دعوت معتبر نیست."
            return await cb.edit_message_text(why)
        for m in await run(members, couple):
            if m != uid:
                await run(notify, m, "joined", f"joined:{couple}:{uid}")
        await cb.edit_message_text("💞 وصل شدید!")
    elif cb.data == "leave":
        couple = await run(membership, uid)
        if couple:
            others = [m for m in await run(members, couple) if m != uid]
            await run(lambda: q(sb.rpc("leave_couple", {"p_user": uid})))
            for m in others:
                await run(notify, m, "left", f"left:{couple}:{uid}")
        await cb.edit_message_text("انجام شد.")
    elif cb.data == "delete":
        couple = await run(membership, uid)
        others = [m for m in await run(members, couple) if m != uid] if couple else []
        await run(sb.auth.admin.delete_user, uid)
        for m in others:
            await run(notify, m, "left", f"deleted:{couple}:{m}")
        await cb.edit_message_text("حساب حذف شد.")
    else:
        c.user_data.pop("invite", None)
        await cb.edit_message_text("لغو شد.")


async def send_outbox(c: ContextTypes.DEFAULT_TYPE):
    for n in await run(lambda: q(sb.rpc("claim_notifications", {"p_limit": 20}))):
        ok, err = True, None
        try:
            p = await run(lambda: q(sb.table("profiles").select("tg_id").eq("id", n["user_id"])))
            await c.bot.send_message(p[0]["tg_id"], TEXTS.get(n["kind"], TEXTS["update"]))
        except Exception as ex:
            ok, err = False, type(ex).__name__
        try:
            await run(lambda: q(sb.rpc("complete_notification", {"p_id": n["id"], "p_ok": ok, "p_error": err})))
        except Exception:
            log.exception("could not record notification result")


async def reminders(c: ContextTypes.DEFAULT_TYPE):
    """Hourly: at 10:00 in each user's own time zone, queue gentle reminders (dedupe keys prevent repeats)."""
    for p in await run(lambda: q(sb.table("profiles").select("id,tz").eq("reminders", True))):
        try:
            now = dt.datetime.now(ZoneInfo(p["tz"]))
            if now.hour != 10:
                continue
            uid, today = p["id"], now.date()
            couple = await run(membership, uid)
            if couple:
                await run(notify, uid, "question", f"q:{uid}:{today}")
                wanted = {(j.month, j.day) for j in (jdatetime.date.fromgregorian(date=today + dt.timedelta(n)) for n in (0, 1, 7))}
                for e in await run(lambda: q(sb.table("events").select("id,event_date").eq("couple_id", couple))):
                    j = jdatetime.date.fromgregorian(date=dt.date.fromisoformat(e["event_date"]))
                    if (j.month, j.day) in wanted:
                        await run(notify, uid, "reminder", f"ev:{uid}:{e['id']}:{today}")
            r = await run(lambda: q(sb.table("cycle_records").select("period_start,cycle_length").eq("user_id", uid)
                                    .order("period_start", desc=True).limit(1)))
            if r and dt.date.fromisoformat(r[0]["period_start"]) + dt.timedelta(r[0]["cycle_length"] - 2) == today:
                await run(notify, uid, "reminder", f"period:{uid}:{today}")
        except Exception as ex:
            log.error("reminder failed: %s", type(ex).__name__)


async def on_error(update, c: ContextTypes.DEFAULT_TYPE):
    log.error("handler failed: %s", type(c.error).__name__)


def main():
    app = Application.builder().token(E["BOT_TOKEN"]).build()
    private = filters.ChatType.PRIVATE  # never leak invite links into groups
    for name, fn in (("start", start), ("invite", invite), ("leave", leave), ("delete_account", delete_account)):
        app.add_handler(CommandHandler(name, fn, filters=private))
    app.add_handler(CallbackQueryHandler(button))
    app.add_error_handler(on_error)
    app.job_queue.run_repeating(send_outbox, interval=15, first=5)
    app.job_queue.run_repeating(reminders, interval=3600, first=30)
    app.run_polling()


if __name__ == "__main__":
    main()
