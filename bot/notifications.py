"""Leased, privacy-safe Telegram delivery for the notification outbox."""
from __future__ import annotations
import asyncio
import logging
from datetime import datetime,time,timedelta,timezone
from typing import Any
from zoneinfo import ZoneInfo,ZoneInfoNotFoundError

logger=logging.getLogger("wanger_couples.notifications")

def _as_time(value:Any)->time:
    if isinstance(value,time): return value.replace(tzinfo=None)
    return datetime.strptime(str(value)[:5],"%H:%M").time()

def is_quiet_now(now:datetime,timezone_name:str,quiet_start:Any,quiet_end:Any)->bool:
    local=now.astimezone(ZoneInfo(timezone_name))
    start,end=_as_time(quiet_start),_as_time(quiet_end)
    if start==end: return False
    current=local.timetz().replace(tzinfo=None)
    return start<=current<end if start<end else current>=start or current<end

def next_quiet_end(now:datetime,timezone_name:str,quiet_start:Any,quiet_end:Any)->datetime:
    zone=ZoneInfo(timezone_name); local=now.astimezone(zone)
    start,end=_as_time(quiet_start),_as_time(quiet_end)
    if start==end: return now.astimezone(timezone.utc)+timedelta(minutes=1)
    if start<end: end_date=local.date()
    else: end_date=local.date()+(timedelta(days=1) if local.timetz().replace(tzinfo=None)>=start else timedelta())
    target=datetime.combine(end_date,end,tzinfo=zone)
    if target<=local: target=datetime.combine(end_date+timedelta(days=1),end,tzinfo=zone)
    return target.astimezone(timezone.utc)

async def _db_call(fn): return await asyncio.to_thread(fn)

class NotificationDispatcher:
    """Consumes only supported, current, non-sensitive outbox notifications."""
    def __init__(self,supabase:Any,app_url:str,batch_size:int=20):
        self.supabase=supabase; self.app_url=app_url
        self.batch_size=max(1,min(int(batch_size),100)); self._last_dead_count:int|None=None

    async def _complete(self,row:dict[str,Any],outcome:str,error:str|None=None,
                        retry_after:int|None=None,permanent:bool=False)->None:
        await _db_call(lambda:self.supabase.rpc("complete_notification",{
            "p_id":row["id"],"p_lock_token":row["lock_token"],"p_outcome":outcome,
            "p_error":error,"p_retry_after_seconds":retry_after,"p_permanent":permanent}).execute())

    async def _defer(self,row:dict[str,Any],until:datetime)->None:
        await _db_call(lambda:self.supabase.rpc("defer_notification",{
            "p_id":row["id"],"p_lock_token":row["lock_token"],"p_until":until.isoformat()}).execute())

    async def _process(self,row:dict[str,Any],telegram_bot:Any)->None:
        row_id,kind=row.get("id"),row.get("kind")
        try:
            profile_result=await _db_call(lambda:self.supabase.table("profiles")
                .select("tg_id,locale,tz").eq("id",row["user_id"]).maybe_single().execute())
            profile=profile_result.data
            if not profile or not profile.get("tg_id"):
                await self._complete(row,"failed","telegram_identity_missing",permanent=True); return
            prefs_result=await _db_call(lambda:self.supabase.table("notification_preferences")
                .select("timezone,quiet_hours_start,quiet_hours_end,enabled_kinds")
                .eq("user_id",row["user_id"]).maybe_single().execute())
            prefs=prefs_result.data or {"timezone":profile.get("tz") or "UTC",
                "quiet_hours_start":"22:00:00","quiet_hours_end":"08:00:00","enabled_kinds":["daily_question"]}
            if kind not in (prefs.get("enabled_kinds") or []):
                await self._complete(row,"cancelled"); return
            if kind!="daily_question":
                await self._complete(row,"failed","unsupported_notification_kind",permanent=True); return
            payload=row.get("payload") or {}
            couple_id,day,question_id=payload.get("couple_id"),payload.get("day"),payload.get("question_id")
            if not couple_id or not day or not question_id:
                await self._complete(row,"failed","invalid_daily_question_payload",permanent=True); return
            membership=await _db_call(lambda:self.supabase.table("couple_members")
                .select("user_id").eq("couple_id",couple_id).eq("user_id",row["user_id"])
                .is_("left_at","null").maybe_single().execute())
            if not membership.data:
                await self._complete(row,"cancelled"); return
            couple=await _db_call(lambda:self.supabase.table("couples")
                .select("questions_enabled").eq("id",couple_id).maybe_single().execute())
            if not couple.data or not couple.data.get("questions_enabled",False):
                await self._complete(row,"cancelled"); return
            answer=await _db_call(lambda:self.supabase.table("answers")
                .select("user_id").eq("couple_id",couple_id).eq("day",day)
                .eq("user_id",row["user_id"]).limit(1).execute())
            if answer.data:
                await self._complete(row,"cancelled"); return
            zone_name=prefs.get("timezone") or profile.get("tz") or "UTC"
            try:
                quiet=is_quiet_now(datetime.now(timezone.utc),zone_name,
                    prefs.get("quiet_hours_start","22:00:00"),prefs.get("quiet_hours_end","08:00:00"))
            except ZoneInfoNotFoundError:
                logger.warning("notification_invalid_timezone; falling back to profile timezone")
                zone_name=profile.get("tz") or "UTC"
                quiet=is_quiet_now(datetime.now(timezone.utc),zone_name,
                    prefs.get("quiet_hours_start","22:00:00"),prefs.get("quiet_hours_end","08:00:00"))
            if quiet:
                until=next_quiet_end(datetime.now(timezone.utc),zone_name,
                    prefs.get("quiet_hours_start","22:00:00"),prefs.get("quiet_hours_end","08:00:00"))
                await self._defer(row,until); return
            question_result=await _db_call(lambda:self.supabase.table("daily_questions")
                .select("prompt_fa,prompt_en").eq("id",question_id).maybe_single().execute())
            question=question_result.data
            if not question:
                await self._complete(row,"failed","question_not_found",permanent=True); return
            if profile.get("locale")=="fa":
                message="💬 پرسش امروز شما آماده است:\n\n"+question["prompt_fa"]+"\n\nبرای ثبت پاسخ، Wanger Couples را باز کن."
                button_label="باز کردن Wanger Couples"
            else:
                message="💬 Your daily question is ready:\n\n"+question["prompt_en"]+"\n\nOpen Wanger Couples to submit your answer."
                button_label="Open Wanger Couples"
            from telegram import InlineKeyboardButton,InlineKeyboardMarkup,WebAppInfo
            keyboard=InlineKeyboardMarkup([[InlineKeyboardButton(button_label,web_app=WebAppInfo(url=self.app_url))]])
            await telegram_bot.send_message(chat_id=int(profile["tg_id"]),text=message,
                reply_markup=keyboard,disable_web_page_preview=True)
            await self._complete(row,"sent")
        except Exception as exc:
            error_type=type(exc).__name__; retry_after=getattr(exc,"retry_after",None)
            if hasattr(retry_after,"total_seconds"): retry_after=int(retry_after.total_seconds())
            elif retry_after is not None: retry_after=int(retry_after)
            permanent=error_type in {"Forbidden","BadRequest","InvalidToken"}
            try:
                await self._complete(row,"failed",error_type,
                    retry_after=max(1,min(retry_after,21600)) if retry_after is not None else None,
                    permanent=permanent)
            except Exception as completion_error:
                logger.warning("notification_completion_failed id=%s error_type=%s",row_id,type(completion_error).__name__)
            logger.warning("notification_delivery_failed id=%s kind=%s error_type=%s permanent=%s",
                row_id,kind,error_type,permanent)

    async def run_once(self,telegram_bot:Any)->int:
        try:
            result=await _db_call(lambda:self.supabase.rpc("claim_notifications",{"p_limit":self.batch_size}).execute())
            rows=result.data or []
        except Exception as exc:
            logger.warning("notification_claim_failed error_type=%s",type(exc).__name__); return 0
        for row in rows: await self._process(row,telegram_bot)
        try:
            dead=await _db_call(lambda:self.supabase.table("notifications_outbox")
                .select("id",count="exact").eq("status","dead").limit(1).execute())
            count=int(dead.count or 0)
            if count and count!=self._last_dead_count: logger.error("notification_dead_letters_present count=%s",count)
            self._last_dead_count=count
        except Exception as exc:
            logger.warning("notification_dead_letter_check_failed error_type=%s",type(exc).__name__)
        return len(rows)
