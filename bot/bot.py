"""Telegram adapter for Wanger Couples.

The bot intentionally contains no legacy-table access. Telegram identity is
created by the tg-auth Edge Function when the user opens the Mini App.
"""
import asyncio
import hashlib
import logging
import os
import secrets
from typing import Any

from supabase import Client, create_client
from telegram import (
    BotCommand,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    MenuButtonWebApp,
    Update,
    WebAppInfo,
)
from telegram.ext import Application, CommandHandler, ContextTypes

from notifications import NotificationDispatcher
from health import HealthServer

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("wanger_couples.bot")

BOT_TOKEN = os.environ["BOT_TOKEN"]
BOT_USERNAME = os.getenv("BOT_USERNAME", "").lstrip("@")
APP_URL = os.environ["APP_URL"].rstrip("/")
SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"]
HEALTH_HOST = os.getenv("HEALTH_HOST", "0.0.0.0")
HEALTH_PORT = int(os.getenv("HEALTH_PORT", "8080"))

# This client is used only by the trusted bot process. Never copy its key to web/.
supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)


def db_call(fn):
    """Run synchronous Supabase SDK work away from the Telegram event loop."""
    return asyncio.to_thread(fn)


async def profile_for(tg_id: int) -> dict[str, Any] | None:
    result = await db_call(
        lambda: supabase.table("profiles")
        .select("id, tg_id, display_name")
        .eq("tg_id", tg_id)
        .maybe_single()
        .execute()
    )
    return result.data


async def active_membership(user_id: str) -> dict[str, Any] | None:
    result = await db_call(
        lambda: supabase.table("couple_members")
        .select("couple_id, user_id")
        .eq("user_id", user_id)
        .is_("left_at", "null")
        .maybe_single()
        .execute()
    )
    return result.data


async def open_app(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if not user or not update.effective_message:
        return

    # Telegram Mini App authentication creates/binds the Supabase profile.
    keyboard = InlineKeyboardMarkup(
        [[InlineKeyboardButton("💞 باز کردن اپ", web_app=WebAppInfo(url=APP_URL))]]
    )
    try:
        await context.bot.set_chat_menu_button(
            chat_id=user.id,
            menu_button=MenuButtonWebApp(text="💞 اپ", web_app=WebAppInfo(url=APP_URL)),
        )
    except Exception as exc:
        logger.warning("mini_app_menu_button_setup_failed error_type=%s", type(exc).__name__)

    await update.effective_message.reply_text(
        "خوش اومدی به Wanger Couples. برای ورود امن، اول اپ رو باز کن. "
        "بعد از ورود می‌تونی با دستور /invite لینک دعوت شریک‌ات رو بسازی.",
        reply_markup=keyboard,
    )


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    message = update.effective_message
    if not user or not message:
        return

    # No invite argument: do not create an account or couple from unverified bot data.
    if not context.args:
        await open_app(update, context)
        return

    token = context.args[0]
    if len(token) > 128 or not token.isascii():
        await message.reply_text("لینک دعوت معتبر نیست یا منقضی شده.")
        return

    try:
        profile = await profile_for(user.id)
        if not profile:
            await open_app(update, context)
            await message.reply_text(
                "اول از داخل Mini App وارد شو؛ سپس همین لینک دعوت را دوباره باز کن."
            )
            return

        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        inviter_row = await db_call(
            lambda: supabase.table("invitations")
            .select("created_by")
            .eq("token_hash", token_hash)
            .maybe_single()
            .execute()
        )
        inviter_id = inviter_row.data.get("created_by") if inviter_row.data else None

        couple_id = await db_call(
            lambda: supabase.rpc(
                "join_couple",
                {"p_user": profile["id"], "p_hash": token_hash},
            ).execute()
        )
        if not couple_id.data:
            raise RuntimeError("join_couple returned no couple id")

        await message.reply_text(
            "💞 دعوت پذیرفته شد و اتصال شما ثبت شد. اپ را باز کن تا ادامه بدهی.",
            reply_markup=InlineKeyboardMarkup(
                [[InlineKeyboardButton("باز کردن Wanger Couples", web_app=WebAppInfo(url=APP_URL))]]
            ),
        )

        if inviter_id and inviter_id != profile["id"]:
            inviter = await db_call(
                lambda: supabase.table("profiles")
                .select("tg_id")
                .eq("id", inviter_id)
                .maybe_single()
                .execute()
            )
            if inviter.data:
                try:
                    await context.bot.send_message(
                        chat_id=int(inviter.data["tg_id"]),
                        text="💞 دعوتت پذیرفته شد. شریک‌ات به زوج متصل شد.",
                    )
                except Exception as exc:
                    logger.warning("inviter_notification_failed error_type=%s", type(exc).__name__)
    except Exception as exc:
        logger.warning("invitation_join_failed error_type=%s", type(exc).__name__)
        await message.reply_text(
            "نتونستم دعوت رو بپذیرم. ممکنه لینک منقضی، استفاده‌شده یا لغوشده باشه. "
            "اطلاعاتت تغییری نکرده؛ دوباره از صاحب دعوت لینک تازه بگیر."
        )


async def invite(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    message = update.effective_message
    if not user or not message:
        return

    try:
        profile = await profile_for(user.id)
        if not profile:
            await open_app(update, context)
            return

        membership = await active_membership(profile["id"])
        if not membership:
            # The database enforces the one-active-couple and max-two-members rules.
            try:
                await db_call(
                    lambda: supabase.rpc(
                        "create_couple", {"p_user": profile["id"]}
                    ).execute()
                )
            except Exception:
                # A concurrent /invite may have created the membership first.
                logger.info("create_couple returned an error; checking membership again")
            membership = await active_membership(profile["id"])

        if not membership:
            raise RuntimeError("No active membership after create_couple")

        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        await db_call(
            lambda: supabase.rpc(
                "create_invitation",
                {"p_user": profile["id"], "p_hash": token_hash},
            ).execute()
        )

        bot_username = BOT_USERNAME or (await context.bot.get_me()).username
        if not bot_username:
            raise RuntimeError("Bot username is unavailable")
        invite_url = f"https://t.me/{bot_username}?start={raw_token}"
        await message.reply_text(
            "لینک دعوت اختصاصی ساخته شد. آن را فقط برای شریک‌ات بفرست. "
            "این لینک یک‌بارمصرف است و پس از ۴۸ ساعت منقضی می‌شود:\n"
            f"{invite_url}"
        )
    except Exception as exc:
        logger.warning("invite_creation_failed error_type=%s", type(exc).__name__)
        await message.reply_text(
            "ساخت دعوت انجام نشد. اگر هنوز وارد Mini App نشده‌ای، اول آن را باز کن و دوباره /invite را بزن."
        )


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if update.effective_message:
        await update.effective_message.reply_text(
            "دستورها:\n"
            "/start - ورود و باز کردن Mini App\n"
            "/invite - ساخت لینک دعوت یک‌بارمصرف برای شریک\n"
            "/help - راهنما"
        )


async def notification_worker_job(context: ContextTypes.DEFAULT_TYPE) -> None:
    dispatcher = context.application.bot_data.get("notification_dispatcher")
    if dispatcher is None:
        return
    await dispatcher.run_once(context.bot)


async def post_init(application: Application) -> None:
    health = HealthServer()
    await health.start(HEALTH_HOST, HEALTH_PORT)
    application.bot_data["health_server"] = health
    application.bot_data["notification_dispatcher"] = NotificationDispatcher(supabase, APP_URL)
    if application.job_queue is None:
        raise RuntimeError("python-telegram-bot JobQueue extra is required for notification delivery")
    application.job_queue.run_repeating(notification_worker_job, interval=10, first=5, name="notification-outbox-worker")
    logger.info("Notification outbox worker scheduled")
    await application.bot.set_my_commands(
        [
            BotCommand("start", "ورود و باز کردن اپ"),
            BotCommand("invite", "ساخت لینک دعوت شریک"),
            BotCommand("help", "راهنما"),
        ]
    )
    health.set_ready(True)
    logger.info("Bot readiness checks passed")


async def post_shutdown(application: Application) -> None:
    health = application.bot_data.get("health_server")
    if health is not None:
        health.set_ready(False)
        await health.close()


def main() -> None:
    application = (
        Application.builder()
        .token(BOT_TOKEN)
        .post_init(post_init)
        .post_shutdown(post_shutdown)
        .build()
    )
    application.add_handler(CommandHandler("start", start))
    application.add_handler(CommandHandler("invite", invite))
    application.add_handler(CommandHandler("help", help_command))
    application.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
