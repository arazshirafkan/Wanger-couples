-- Phase 5: trusted Telegram outbox delivery, per-user preferences and retry leases.
-- Apply after the Phase 4 daily-question migration.
alter table public.notifications_outbox add column if not exists lock_token uuid;
alter table public.notifications_outbox drop constraint if exists notifications_outbox_status_check;
alter table public.notifications_outbox add constraint notifications_outbox_status_check
  check (status in ('pending','sending','sent','failed','dead','cancelled'));
alter table public.notifications_outbox alter column max_attempts set default 6;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  timezone text not null default 'UTC',
  quiet_hours_start time not null default time '22:00',
  quiet_hours_end time not null default time '08:00',
  enabled_kinds text[] not null default array['daily_question']::text[],
  updated_at timestamptz not null default now(),
  constraint notification_preferences_enabled_kinds_check
    check (enabled_kinds <@ array['daily_question','relationship','event','system']::text[])
);
insert into public.notification_preferences(user_id,timezone)
select p.id,case when exists(select 1 from pg_catalog.pg_timezone_names z where z.name=p.tz)
  then p.tz else 'UTC' end
from public.profiles p on conflict(user_id) do nothing;
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon,authenticated;
grant all on public.notification_preferences to service_role;

create or replace function public.get_my_notification_preferences()
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  insert into public.notification_preferences(user_id,timezone)
  select (select auth.uid()),case when exists(
    select 1 from pg_catalog.pg_timezone_names z where z.name=p.tz
  ) then p.tz else 'UTC' end
  from public.profiles p where p.id=(select auth.uid())
  on conflict(user_id) do nothing;
  select jsonb_build_object('timezone',n.timezone,
    'quiet_hours_start',n.quiet_hours_start,'quiet_hours_end',n.quiet_hours_end,
    'enabled_kinds',to_jsonb(n.enabled_kinds))
  into result from public.notification_preferences n
  where n.user_id=(select auth.uid());
  return result;
end $$;

create or replace function public.set_my_notification_preferences(
  p_timezone text,p_quiet_hours_start time,p_quiet_hours_end time,p_enabled_kinds text[]
) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
  uid := (select auth.uid());
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_timezone is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone)
    then raise exception 'invalid_timezone'; end if;
  if p_quiet_hours_start is null or p_quiet_hours_end is null then
    raise exception 'invalid_quiet_hours'; end if;
  if p_enabled_kinds is null or cardinality(p_enabled_kinds)>4
    or exists(select 1 from unnest(p_enabled_kinds) k
      where k not in ('daily_question','relationship','event','system'))
    or cardinality(p_enabled_kinds)<>(select count(distinct k) from unnest(p_enabled_kinds) k)
    then raise exception 'invalid_notification_kinds'; end if;
  insert into public.notification_preferences(user_id,timezone,quiet_hours_start,quiet_hours_end,enabled_kinds,updated_at)
  values(uid,p_timezone,p_quiet_hours_start,p_quiet_hours_end,p_enabled_kinds,now())
  on conflict(user_id) do update set timezone=excluded.timezone,
    quiet_hours_start=excluded.quiet_hours_start,quiet_hours_end=excluded.quiet_hours_end,
    enabled_kinds=excluded.enabled_kinds,updated_at=now();
end $$;

create or replace function public.claim_notifications(p_limit int default 20)
returns setof public.notifications_outbox language plpgsql security definer set search_path='' as $$
begin
  if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_claim_limit'; end if;
  return query
  with candidates as (
    select o.id from public.notifications_outbox o
    where ((o.status in ('pending','failed') and o.next_attempt_at<=now())
      or (o.status='sending' and o.locked_at<now()-interval '5 minutes'))
    order by o.next_attempt_at,o.created_at limit p_limit for update skip locked
  )
  update public.notifications_outbox o set status='sending',attempts=o.attempts+1,
    locked_at=now(),lock_token=gen_random_uuid()
  from candidates c where o.id=c.id returning o.*;
end $$;

drop function if exists public.complete_notification(uuid,boolean,text);
create or replace function public.complete_notification(
  p_id uuid,p_lock_token uuid,p_outcome text,p_error text default null,
  p_retry_after_seconds integer default null,p_permanent boolean default false
) returns void language plpgsql security definer set search_path='' as $$
declare current_attempts integer; current_max integer;
begin
  if p_outcome not in ('sent','cancelled','failed') then raise exception 'invalid_notification_outcome'; end if;
  select attempts,max_attempts into current_attempts,current_max
  from public.notifications_outbox
  where id=p_id and status='sending' and lock_token=p_lock_token for update;
  if not found then raise exception 'notification_lease_lost'; end if;
  update public.notifications_outbox set
    status=case when p_outcome='sent' then 'sent'
      when p_outcome='cancelled' then 'cancelled'
      when p_permanent or current_attempts>=current_max then 'dead' else 'failed' end,
    last_error=case when p_outcome='failed' then left(coalesce(p_error,'delivery_failed'),500) else null end,
    sent_at=case when p_outcome='sent' then now() else null end,
    next_attempt_at=case when p_outcome<>'failed' or p_permanent or current_attempts>=current_max
      then next_attempt_at else now()+make_interval(secs=>least(21600,greatest(1,coalesce(
        p_retry_after_seconds,30*power(2,least(current_attempts-1,10))::integer)))) end,
    locked_at=null,lock_token=null
  where id=p_id and status='sending' and lock_token=p_lock_token;
end $$;

create or replace function public.defer_notification(p_id uuid,p_lock_token uuid,p_until timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_until is null or p_until<=now() then raise exception 'invalid_defer_until'; end if;
  update public.notifications_outbox set status='pending',attempts=greatest(attempts-1,0),
    next_attempt_at=p_until,locked_at=null,lock_token=null,last_error=null
  where id=p_id and status='sending' and lock_token=p_lock_token;
  if not found then raise exception 'notification_lease_lost'; end if;
end $$;

revoke all on function public.get_my_notification_preferences() from public,anon;
revoke all on function public.set_my_notification_preferences(text,time,time,text[]) from public,anon;
revoke all on function public.claim_notifications(integer) from public,anon,authenticated;
revoke all on function public.complete_notification(uuid,uuid,text,text,integer,boolean) from public,anon,authenticated;
revoke all on function public.defer_notification(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.get_my_notification_preferences() to authenticated;
grant execute on function public.set_my_notification_preferences(text,time,time,text[]) to authenticated;
grant execute on function public.claim_notifications(integer) to service_role;
grant execute on function public.complete_notification(uuid,uuid,text,text,integer,boolean) to service_role;
grant execute on function public.defer_notification(uuid,uuid,timestamptz) to service_role;

create or replace function public.purge_expired_operational_data()
returns jsonb language plpgsql security definer set search_path='' as $$
declare nonce_count integer; rate_count integer; session_count integer; outbox_count integer;
begin
  delete from public.telegram_auth_nonces where created_at<now()-interval '24 hours';
  get diagnostics nonce_count=row_count;
  delete from public.telegram_auth_rate_limits where window_start<now()-interval '7 days';
  get diagnostics rate_count=row_count;
  delete from public.app_auth_sessions where started_at<now()-interval '30 days';
  get diagnostics session_count=row_count;
  delete from public.notifications_outbox
  where (status in ('sent','cancelled') and coalesce(sent_at,created_at)<now()-interval '30 days')
    or (status in ('failed','dead') and created_at<now()-interval '90 days');
  get diagnostics outbox_count=row_count;
  return jsonb_build_object('telegram_nonces_deleted',nonce_count,'rate_limits_deleted',rate_count,
    'sessions_deleted',session_count,'outbox_rows_deleted',outbox_count);
end $$;
revoke all on function public.purge_expired_operational_data() from public,anon,authenticated;
grant execute on function public.purge_expired_operational_data() to service_role;
