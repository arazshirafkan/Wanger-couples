-- An invalid time zone would make every outbox claim fail (one user could stall all notifications).
update public.profiles set tz='UTC' where tz not in (select name from pg_timezone_names);
create function public.check_tz() returns trigger language plpgsql set search_path='' as $$
begin if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.tz) then raise exception 'bad_tz'; end if; return new; end $$;
create trigger check_tz before insert or update of tz on public.profiles for each row execute function public.check_tz();
alter table public.profiles add column reminders boolean not null default true,
  add column quiet_start int not null default 23 check (quiet_start between 0 and 23),
  add column quiet_end int not null default 9 check (quiet_end between 0 and 23);
grant update(reminders,quiet_start,quiet_end) on public.profiles to authenticated;

create table public.comfort_notes(
  user_id uuid not null references public.profiles(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  body text not null check (char_length(body)<=500), primary key(user_id,couple_id));
create table public.miss_daily(
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null, taps int not null default 1, primary key(couple_id,user_id,day));
alter table public.comfort_notes enable row level security;
alter table public.miss_daily enable row level security;
create policy cn_sel on public.comfort_notes for select using (user_id=(select auth.uid()) or (public.is_active_member(couple_id) and public.shares_couple_with(user_id)));
create policy cn_ins on public.comfort_notes for insert with check (user_id=(select auth.uid()) and public.is_active_member(couple_id));
create policy cn_upd on public.comfort_notes for update using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()) and public.is_active_member(couple_id));
create policy cn_del on public.comfort_notes for delete using (user_id=(select auth.uid()));
create policy ms_sel on public.miss_daily for select using (public.is_active_member(couple_id));
revoke all on public.comfort_notes, public.miss_daily from anon, authenticated;
grant select,insert,update,delete on public.comfort_notes to authenticated;
grant select on public.miss_daily to authenticated;
grant all on public.comfort_notes, public.miss_daily to service_role;

create function public.local_today() returns date language sql stable security definer set search_path='' as $$
  select (now() at time zone tz)::date from public.profiles where id=(select auth.uid()) $$;
create function public.send_miss(p_couple uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_active_member(p_couple) then raise exception 'not_member'; end if;
  insert into public.miss_daily as m(couple_id,user_id,day) values(p_couple,(select auth.uid()),public.local_today())
    on conflict(couple_id,user_id,day) do update set taps=least(m.taps+1,100);
  insert into public.notifications_outbox(user_id,kind,dedupe_key)
    select user_id,'miss','miss:'||user_id||':'||floor(extract(epoch from now())/600) from public.couple_members
    where couple_id=p_couple and left_at is null and user_id<>(select auth.uid())
    on conflict(dedupe_key) do nothing;
end $$;
create function public.open_question(p_couple uuid) returns table(q_day date, q_id int) language plpgsql security definer set search_path='' as $$
declare d date;
begin
  if not public.is_active_member(p_couple) then return; end if;
  d := public.local_today();
  insert into public.question_log(couple_id,day,question_id) values(p_couple,d,abs(d - date '2026-01-01')) on conflict do nothing;
  return query select day, question_id from public.question_log where couple_id=p_couple and day=d;
end $$;
-- Claim only for users outside their quiet hours.
create or replace function public.claim_notifications(p_limit int default 20) returns setof public.notifications_outbox
language sql security definer set search_path='' as $$
  update public.notifications_outbox o set status='sending', attempts=o.attempts+1, locked_at=now()
  where o.id in (select n.id from public.notifications_outbox n join public.profiles p on p.id=n.user_id
    cross join lateral (select extract(hour from now() at time zone p.tz)::int h) t
    where ((n.status in ('pending','failed') and n.next_attempt_at<=now()) or (n.status='sending' and n.locked_at<now()-interval '5 minutes'))
      and not case when p.quiet_start<=p.quiet_end then t.h>=p.quiet_start and t.h<p.quiet_end else t.h>=p.quiet_start or t.h<p.quiet_end end
    order by n.next_attempt_at limit p_limit for update of n skip locked) returning o.* $$;
revoke execute on function public.check_tz(), public.local_today(), public.send_miss(uuid), public.open_question(uuid) from public, anon;
grant execute on function public.local_today(), public.send_miss(uuid), public.open_question(uuid) to authenticated, service_role;
