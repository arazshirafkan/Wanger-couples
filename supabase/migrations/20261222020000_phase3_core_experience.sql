-- Phase 3: core couple experience (anniversaries, birthdays, daily miss-you signal, locale/timezone).
-- Safe additive migration; all couple content remains scoped to active membership.

alter table public.events
  add column if not exists event_type text not null default 'custom'
  check (event_type in ('birthday','anniversary','custom'));

create table if not exists public.miss_you_signals (
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  local_day date not null,
  created_at timestamptz not null default now(),
  primary key (couple_id,user_id,local_day)
);
create index if not exists miss_you_signals_couple_day
  on public.miss_you_signals(couple_id,local_day desc);
alter table public.miss_you_signals enable row level security;
drop policy if exists miss_you_select on public.miss_you_signals;
create policy miss_you_select on public.miss_you_signals for select using (
  public.is_active_member(couple_id)
);
revoke all on public.miss_you_signals from anon, authenticated;
grant select on public.miss_you_signals to authenticated;

create or replace function public.get_miss_you_counts()
returns table(my_count bigint, partner_count bigint, sent_today boolean)
language plpgsql
stable
security definer
set search_path=''
as $$
declare c uuid; partner uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  select m.couple_id into c from public.couple_members m
   where m.user_id=(select auth.uid()) and m.left_at is null limit 1;
  if c is null then return query select 0::bigint,0::bigint,false; return; end if;
  select m.user_id into partner from public.couple_members m
   where m.couple_id=c and m.left_at is null and m.user_id<>(select auth.uid()) limit 1;
  return query
    select count(*) filter(where s.user_id=(select auth.uid())),
           count(*) filter(where s.user_id=partner),
           exists(select 1 from public.miss_you_signals x
             where x.couple_id=c and x.user_id=(select auth.uid())
               and x.local_day=(now() at time zone coalesce(
                 (select p.tz from public.profiles p where p.id=(select auth.uid())),'UTC'))::date)
      from public.miss_you_signals s where s.couple_id=c;
end
$$;
revoke all on function public.get_miss_you_counts() from public,anon;
grant execute on function public.get_miss_you_counts() to authenticated;

create or replace function public.send_miss_you()
returns table(my_count bigint, partner_count bigint, sent_today boolean)
language plpgsql
security definer
set search_path=''
as $$
declare c uuid; zone_name text; today_local date; inserted integer;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  select m.couple_id into c from public.couple_members m
   where m.user_id=(select auth.uid()) and m.left_at is null limit 1;
  if c is null then raise exception 'couple_required'; end if;
  if (select count(*) from public.couple_members m where m.couple_id=c and m.left_at is null)<>2 then
    raise exception 'active_partner_required';
  end if;
  select coalesce(p.tz,'UTC') into zone_name from public.profiles p where p.id=(select auth.uid());
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=zone_name) then zone_name:='UTC'; end if;
  today_local:=(now() at time zone zone_name)::date;
  insert into public.miss_you_signals(couple_id,user_id,local_day)
  values(c,(select auth.uid()),today_local)
  on conflict(couple_id,user_id,local_day) do nothing;
  get diagnostics inserted=row_count;
  return query select * from public.get_miss_you_counts();
end
$$;
revoke all on function public.send_miss_you() from public,anon;
grant execute on function public.send_miss_you() to authenticated;

-- Never carry an old relationship's aggregate signals into a later pairing.
create or replace function public.clear_miss_you_on_separation()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if tg_op='DELETE' or (old.left_at is null and new.left_at is not null) then
    delete from public.miss_you_signals where couple_id=old.couple_id;
  end if;
  return new;
end
$$;
drop trigger if exists clear_miss_you_after_separation on public.couple_members;
create trigger clear_miss_you_after_separation
after update of left_at on public.couple_members
for each row execute function public.clear_miss_you_on_separation();
drop trigger if exists clear_miss_you_after_member_delete on public.couple_members;
create trigger clear_miss_you_after_member_delete
after delete on public.couple_members
for each row execute function public.clear_miss_you_on_separation();
revoke all on function public.clear_miss_you_on_separation() from public,anon,authenticated;

-- The cycle's "today" boundary follows the owner's saved IANA timezone.
create or replace function public.reject_future_cycle_record()
returns trigger
language plpgsql
set search_path=''
as $$
declare zone_name text;
begin
  select coalesce(p.tz,'UTC') into zone_name
    from public.profiles p where p.id=new.user_id;
  if new.period_start > (now() at time zone coalesce(zone_name,'UTC'))::date then
    raise exception 'cycle_start_in_future';
  end if;
  return new;
end
$$;
revoke all on function public.reject_future_cycle_record() from public,anon,authenticated;

create or replace function public.update_my_preferences(
  p_timezone text,
  p_locale text,
  p_relationship_start_date date
)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare c uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if p_locale not in ('fa','en') then raise exception 'invalid_locale'; end if;
  if p_timezone is null or not exists(
    select 1 from pg_catalog.pg_timezone_names where name=p_timezone
  ) then raise exception 'invalid_timezone'; end if;
  if p_relationship_start_date is not null and
     p_relationship_start_date>(now() at time zone p_timezone)::date then
    raise exception 'relationship_date_in_future';
  end if;
  update public.profiles set tz=p_timezone,locale=p_locale where id=(select auth.uid());
  select m.couple_id into c from public.couple_members m
   where m.user_id=(select auth.uid()) and m.left_at is null limit 1;
  if c is not null then
    update public.couples set relationship_start_date=p_relationship_start_date where id=c;
  elsif p_relationship_start_date is not null then
    raise exception 'couple_required';
  end if;
end
$$;
revoke all on function public.update_my_preferences(text,text,date) from public,anon;
grant execute on function public.update_my_preferences(text,text,date) to authenticated;

create or replace function public.reject_invalid_profile_timezone()
returns trigger
language plpgsql
set search_path=''
as $$
begin
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.tz) then
    raise exception 'invalid_timezone';
  end if;
  return new;
end
$$;
drop trigger if exists profiles_timezone_valid on public.profiles;
create trigger profiles_timezone_valid before insert or update of tz on public.profiles
for each row execute function public.reject_invalid_profile_timezone();
revoke all on function public.reject_invalid_profile_timezone() from public,anon,authenticated;
