-- 1) A couple that anyone left (or deleted their account from) is closed forever: a new person can never see the ex's shared data.
alter table public.couples add column closed_at timestamptz;
create or replace function public.enforce_two_members() returns trigger language plpgsql set search_path='' as $$
declare closed timestamptz;
begin
  select closed_at into closed from public.couples where id=new.couple_id for update;
  if new.left_at is null and closed is not null then raise exception 'couple_closed'; end if;
  if new.left_at is null and (select count(*) from public.couple_members
      where couple_id=new.couple_id and left_at is null and user_id<>new.user_id)>=2 then raise exception 'couple_full'; end if;
  return new; end $$;
create function public.close_couple() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' or new.left_at is not null then
    update public.couples set closed_at=coalesce(closed_at,now()) where id=old.couple_id; end if;
  return null; end $$;
create trigger close_couple after update of left_at or delete on public.couple_members for each row execute function public.close_couple();
-- 2) The answers policy queried its own table (infinite recursion at query time).
create function public.has_answered(c uuid, q date) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.answers where couple_id=c and day=q and user_id=(select auth.uid())) $$;
drop policy a_sel on public.answers;
create policy a_sel on public.answers for select using (user_id=(select auth.uid()) or (public.is_active_member(couple_id) and public.has_answered(couple_id,day)));
-- 3) Outsiders must not be able to probe someone's consent state.
create or replace function public.has_consent(u uuid, c uuid, s text) returns boolean language sql stable security definer set search_path='' as $$
  select public.is_active_member(c) and exists(select 1 from public.sharing_consents where user_id=u and couple_id=c and scope=s and granted) $$;
-- 4) Cycle: opt-in flag, symptoms (owner only), no future dates, no wrap-around when the period is late.
alter table public.profiles add column tracks_cycle boolean not null default false;
grant update(tracks_cycle) on public.profiles to authenticated;
alter table public.cycle_records add constraint not_future check (period_start <= current_date + 1);
create table public.cycle_symptoms(
  user_id uuid not null references public.profiles(id) on delete cascade, day date not null,
  symptoms text[] not null default '{}' check (cardinality(symptoms)<=12 and char_length(array_to_string(symptoms,','))<=300),
  primary key(user_id,day));
alter table public.cycle_symptoms enable row level security;
create policy s_all on public.cycle_symptoms for all using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
revoke all on public.cycle_symptoms from anon, authenticated;
grant select,insert,update,delete on public.cycle_symptoms to authenticated;
grant all on public.cycle_symptoms to service_role;
create or replace function public.partner_cycle_view(p_couple uuid) returns table(cycle_day int, phase text, is_estimate boolean)
language plpgsql stable security definer set search_path='' as $$
declare p uuid; r record; d int; ov int;
begin
  if not public.is_active_member(p_couple) then return; end if;
  select user_id into p from public.couple_members where couple_id=p_couple and left_at is null and user_id<>(select auth.uid());
  if p is null or not public.has_consent(p,p_couple,'cycle_phase') then return; end if;
  select cr.period_start, cr.cycle_length, pr.tz into r from public.cycle_records cr
    join public.profiles pr on pr.id=cr.user_id where cr.user_id=p order by cr.period_start desc limit 1;
  if not found then return; end if;
  d := (now() at time zone r.tz)::date - r.period_start + 1; ov := r.cycle_length-14;
  return query select d, case when d>r.cycle_length then 'unknown' when d<=5 then 'menstruation' when d<ov-4 then 'follicular'
    when d<=ov+1 then 'fertile_window_estimate' else 'luteal' end, true;
end $$;
revoke execute on function public.close_couple(), public.has_answered(uuid,date) from public, anon, authenticated;
grant execute on function public.has_answered(uuid,date) to authenticated, service_role;
alter default privileges in schema public revoke execute on functions from public;
