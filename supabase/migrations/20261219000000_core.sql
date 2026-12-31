-- Phase 1+2: identity, couples, consent, RLS, outbox. The legacy `docs` table is left untouched.
create table public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  tg_id bigint unique not null,
  display_name text check (char_length(display_name) <= 60),
  nickname text check (char_length(nickname) <= 40),
  birthday date, tz text not null default 'UTC',
  locale text not null default 'fa' check (locale in ('fa','en')),
  photo_path text, created_at timestamptz not null default now());
create table public.couples(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
create table public.couple_members(
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(), left_at timestamptz,
  primary key(couple_id, user_id));
create unique index one_active_couple on public.couple_members(user_id) where left_at is null;
create table public.invitations(
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  token_hash text unique not null, expires_at timestamptz not null,
  used_by uuid references public.profiles(id) on delete set null, used_at timestamptz, revoked_at timestamptz);
create table public.sharing_consents(
  user_id uuid not null references public.profiles(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  scope text not null check (scope in ('mood','cycle_phase','notification_details')),
  granted boolean not null default false, granted_at timestamptz, revoked_at timestamptz,
  primary key(user_id, couple_id, scope));
create table public.diary_entries(
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  visibility text not null default 'shared' check (visibility in ('shared','private')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) <= 5000),
  category text, mood text, created_at timestamptz not null default now());
create table public.mood_updates(
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) <= 16), label text not null check (char_length(label) <= 40),
  activity text check (char_length(activity) <= 40), note text check (char_length(note) <= 500),
  created_at timestamptz not null default now());
create table public.events(
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 80), event_date date not null,
  icon text, created_at timestamptz not null default now());
create table public.cycle_records(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null, cycle_length int not null default 28 check (cycle_length between 15 and 60),
  created_at timestamptz not null default now(), unique(user_id, period_start));
create table public.question_log(
  couple_id uuid not null references public.couples(id) on delete cascade,
  day date not null, question_id int not null, primary key(couple_id, day));
create table public.answers(
  couple_id uuid not null, day date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000), created_at timestamptz not null default now(),
  primary key(couple_id, day, user_id),
  foreign key(couple_id, day) references public.question_log(couple_id, day) on delete cascade);
create table public.notifications_outbox(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null, payload jsonb not null default '{}', dedupe_key text unique not null,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','dead')),
  attempts int not null default 0, max_attempts int not null default 5,
  next_attempt_at timestamptz not null default now(), locked_at timestamptz, last_error text,
  created_at timestamptz not null default now(), sent_at timestamptz);
create index outbox_due on public.notifications_outbox(status, next_attempt_at);

-- Max two ACTIVE members per couple, enforced under a row lock (safe against concurrent joins).
create function public.enforce_two_members() returns trigger language plpgsql set search_path='' as $$
declare active_count integer;
begin
  perform 1 from public.couples where id = new.couple_id for update;
  if new.left_at is null and (
      tg_op = 'INSERT'
      or (tg_op = 'UPDATE' and old.left_at is not null)
  ) then
    select count(*) into active_count
      from public.couple_members
      where couple_id = new.couple_id
        and left_at is null
        and (tg_op = 'INSERT' or user_id <> new.user_id);
    if active_count >= 2 then
      raise exception 'couple_full';
    end if;
  end if;
  return new;
end $$;
create trigger two_members before insert or update of left_at on public.couple_members
  for each row execute function public.enforce_two_members();

-- Account deletion: private content is purged; shared content stays for the partner (author becomes NULL).
create function public.purge_private() returns trigger language plpgsql security definer set search_path='' as $$
begin delete from public.diary_entries where author_id = old.id and visibility = 'private'; return old; end $$;
create trigger purge_private before delete on public.profiles for each row execute function public.purge_private();

-- RLS helpers (security definer so policies do not recurse)
create function public.is_active_member(c uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.couple_members where couple_id=c and user_id=(select auth.uid()) and left_at is null) $$;
create function public.shares_couple_with(u uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.couple_members a join public.couple_members b on a.couple_id=b.couple_id
    where a.user_id=(select auth.uid()) and b.user_id=u and a.left_at is null and b.left_at is null) $$;
create function public.has_consent(u uuid, c uuid, s text) returns boolean language sql stable security definer set search_path='' as $function$
  select exists(select 1 from public.sharing_consents where user_id=u and couple_id=c and scope=s and granted) $function$;
-- Exposes consent only to an active member of the same couple, and only for an active partner.
create function public.can_view_mood(u uuid, c uuid) returns boolean language sql stable security definer set search_path='' as $function$
  select public.is_active_member(c)
    and exists(select 1 from public.couple_members m
      where m.couple_id=c and m.user_id=u and m.left_at is null)
    and public.has_consent(u,c,'mood') $function$;

alter table public.profiles enable row level security;
alter table public.couples enable row level security;
alter table public.couple_members enable row level security;
alter table public.invitations enable row level security;
alter table public.sharing_consents enable row level security;
alter table public.diary_entries enable row level security;
alter table public.mood_updates enable row level security;
alter table public.events enable row level security;
alter table public.cycle_records enable row level security;
alter table public.question_log enable row level security;
alter table public.answers enable row level security;
alter table public.notifications_outbox enable row level security;

-- Profile rows contain private fields (birthday, timezone, Telegram ID); expose only the owner's row.
create policy p_sel on public.profiles for select using (id=(select auth.uid()));
create policy p_upd on public.profiles for update using (id=(select auth.uid())) with check (id=(select auth.uid()));
create policy m_sel on public.couple_members for select using (user_id=(select auth.uid()) or public.is_active_member(couple_id));
create policy c_sel on public.sharing_consents for select using (user_id=(select auth.uid()));
create policy d_sel on public.diary_entries for select using (author_id=(select auth.uid()) or (visibility='shared' and public.is_active_member(couple_id)));
create policy d_ins on public.diary_entries for insert with check (author_id=(select auth.uid()) and public.is_active_member(couple_id));
create policy d_upd on public.diary_entries for update using (author_id=(select auth.uid())) with check (author_id=(select auth.uid()) and public.is_active_member(couple_id));
create policy d_del on public.diary_entries for delete using (author_id=(select auth.uid()));
create policy mo_sel on public.mood_updates for select using (user_id=(select auth.uid()) or public.can_view_mood(user_id,couple_id));
create policy mo_ins on public.mood_updates for insert with check (user_id=(select auth.uid()) and public.is_active_member(couple_id));
create policy e_sel on public.events for select using (public.is_active_member(couple_id));
create policy e_ins on public.events for insert with check (created_by=(select auth.uid()) and public.is_active_member(couple_id));
create policy e_upd on public.events for update using (created_by=(select auth.uid())) with check (created_by=(select auth.uid()) and public.is_active_member(couple_id));
create policy e_del on public.events for delete using (created_by=(select auth.uid()));
create policy cy_all on public.cycle_records for all using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy q_sel on public.question_log for select using (public.is_active_member(couple_id));
create function public.has_answer_for_day(p_couple uuid, p_day date) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.answers a
    where a.couple_id = p_couple
      and a.day = p_day
      and a.user_id = (select auth.uid())
  )
$$;
create policy a_sel on public.answers for select using (
  user_id = (select auth.uid())
  or (public.is_active_member(couple_id) and public.has_answer_for_day(couple_id, day))
);
create policy a_ins on public.answers for insert with check (user_id=(select auth.uid()) and public.is_active_member(couple_id));
-- couples, invitations, notifications_outbox: no policies = server (service_role) only.

-- User-facing functions
create function public.set_consent(p_couple uuid, p_scope text, p_granted boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_active_member(p_couple) then raise exception 'not_member'; end if;
  insert into public.sharing_consents(user_id,couple_id,scope,granted,granted_at,revoked_at)
  values((select auth.uid()),p_couple,p_scope,p_granted,case when p_granted then now() end,case when not p_granted then now() end)
  on conflict(user_id,couple_id,scope) do update set granted=excluded.granted,
    granted_at=case when excluded.granted then now() else public.sharing_consents.granted_at end,
    revoked_at=case when excluded.granted then null else now() end;
end $$;

-- Partner sees only an ESTIMATED phase, never raw dates, and only with consent.
create function public.partner_cycle_view(p_couple uuid) returns table(cycle_day int, phase text, is_estimate boolean)
language plpgsql stable security definer set search_path='' as $$
declare p uuid; r record; d int; ov int;
begin
  if not public.is_active_member(p_couple) then return; end if;
  select user_id into p from public.couple_members where couple_id=p_couple and left_at is null and user_id<>(select auth.uid());
  if p is null or not public.has_consent(p,p_couple,'cycle_phase') then return; end if;
  select cr.period_start, cr.cycle_length, pr.tz into r from public.cycle_records cr
    join public.profiles pr on pr.id=cr.user_id where cr.user_id=p order by cr.period_start desc limit 1;
  if not found then return; end if;
  d := ((((now() at time zone r.tz)::date - r.period_start) % r.cycle_length) + r.cycle_length) % r.cycle_length + 1;
  ov := r.cycle_length - 14;
  return query select d, case when d<=5 then 'menstruation' when d<ov-4 then 'follicular'
    when d<=ov+1 then 'fertile_window_estimate' else 'luteal' end, true;
end $$;

create function public.export_my_data() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'profile',(select to_jsonb(p) from public.profiles p where id=(select auth.uid())),
    'diary',(select coalesce(jsonb_agg(to_jsonb(d)),'[]') from public.diary_entries d where author_id=(select auth.uid())),
    'moods',(select coalesce(jsonb_agg(to_jsonb(m)),'[]') from public.mood_updates m where user_id=(select auth.uid())),
    'cycle_records',(select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.cycle_records c where user_id=(select auth.uid())),
    'answers',(select coalesce(jsonb_agg(to_jsonb(a)),'[]') from public.answers a where user_id=(select auth.uid()))) $$;

-- Server-only functions (bot / Edge Function, service_role)
create function public.create_couple(p_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
  if exists(select 1 from public.couple_members where user_id=p_user and left_at is null) then raise exception 'already_in_couple'; end if;
  insert into public.couples default values returning id into c;
  insert into public.couple_members(couple_id,user_id) values(c,p_user);
  return c; end $$;
create function public.create_invitation(p_user uuid, p_hash text, p_ttl interval default '48 hours') returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid; i uuid;
begin
  if p_ttl < interval '1 hour' or p_ttl > interval '7 days' then
    raise exception 'invalid_invitation_ttl';
  end if;
  select couple_id into c from public.couple_members where user_id=p_user and left_at is null;
  if c is null then raise exception 'not_in_couple'; end if;
  -- Serialize invitation rotation so concurrent requests cannot leave two live tokens.
  perform 1 from public.couples where id=c for update;
  -- Recheck after acquiring the lock: the user may have left while this call waited.
  if not exists(select 1 from public.couple_members where couple_id=c and user_id=p_user and left_at is null) then
    raise exception 'not_in_couple';
  end if;
  update public.invitations set revoked_at=now() where couple_id=c and used_at is null and revoked_at is null;
  insert into public.invitations(couple_id,created_by,token_hash,expires_at) values(c,p_user,p_hash,now()+p_ttl) returning id into i;
  return i; end $$;
create function public.join_couple(p_user uuid, p_hash text) returns uuid language plpgsql security definer set search_path='' as $$
declare inv public.invitations;
begin
  select * into inv from public.invitations where token_hash=p_hash for update;
  if not found or inv.used_at is not null or inv.revoked_at is not null or inv.expires_at<now() then raise exception 'invalid_invitation'; end if;
  if exists(select 1 from public.couple_members where user_id=p_user and left_at is null) then raise exception 'already_in_couple'; end if;
  insert into public.couple_members(couple_id,user_id) values(inv.couple_id,p_user)
    on conflict(couple_id,user_id) do update set left_at=null, joined_at=now();
  update public.invitations set used_by=p_user, used_at=now() where id=inv.id;
  return inv.couple_id; end $$;
create function public.leave_couple(p_user uuid) returns void language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
  select couple_id into c from public.couple_members where user_id=p_user and left_at is null;
  if c is null then return; end if;
  -- Serialize leaving against invitation creation for this couple.
  perform 1 from public.couples where id=c for update;
  if not exists(select 1 from public.couple_members where couple_id=c and user_id=p_user and left_at is null) then return; end if;
  update public.couple_members set left_at=now() where couple_id=c and user_id=p_user;
  -- Separation revokes every consent in this couple, not only the departing user's grants.
  update public.sharing_consents set granted=false, revoked_at=now() where couple_id=c and granted;
  update public.invitations set revoked_at=now() where couple_id=c and used_at is null and revoked_at is null; end $$;
create function public.claim_notifications(p_limit int default 20) returns setof public.notifications_outbox
language sql security definer set search_path='' as $$
  update public.notifications_outbox o set status='sending', attempts=o.attempts+1, locked_at=now()
  where o.id in (select id from public.notifications_outbox
    where ((status in ('pending','failed') and next_attempt_at<=now()) or (status='sending' and locked_at<now()-interval '5 minutes'))
    order by next_attempt_at limit p_limit for update skip locked) returning o.* $$;
create function public.complete_notification(p_id uuid, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path='' as $$
  update public.notifications_outbox set locked_at=null, last_error=p_error,
    status=case when p_ok then 'sent' when attempts>=max_attempts then 'dead' else 'failed' end,
    sent_at=case when p_ok then now() end,
    next_attempt_at=case when p_ok then next_attempt_at else now()+make_interval(mins=>power(2,attempts)::int) end
  where id=p_id $$;

-- Privileges: deny by default, then grant only what the app needs.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant select on public.profiles, public.couple_members, public.sharing_consents, public.question_log to authenticated;
grant update(display_name,nickname,birthday,tz,locale,photo_path) on public.profiles to authenticated;
grant select,insert,update,delete on public.diary_entries, public.events, public.cycle_records to authenticated;
grant select,insert on public.mood_updates, public.answers to authenticated;
grant execute on function public.is_active_member(uuid), public.has_answer_for_day(uuid,date), public.can_view_mood(uuid,uuid),
  public.set_consent(uuid,text,boolean), public.partner_cycle_view(uuid), public.export_my_data() to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;


-- Telegram WebApp authentication abuse controls. Only the trusted Edge Function
-- (service_role) may access these records; raw initData is never stored.
create table public.telegram_auth_nonces(
  init_data_hash text primary key check (init_data_hash ~ '^[a-f0-9]{64}$'),
  tg_id bigint not null,
  auth_date timestamptz not null,
  created_at timestamptz not null default now()
);
create index telegram_auth_nonces_created_at on public.telegram_auth_nonces(created_at);
alter table public.telegram_auth_nonces enable row level security;

create table public.telegram_auth_rate_limits(
  tg_id bigint not null,
  window_start timestamptz not null,
  request_count integer not null check (request_count between 1 and 10),
  primary key(tg_id, window_start)
);
alter table public.telegram_auth_rate_limits enable row level security;

create function public.consume_telegram_auth_rate_limit(p_tg_id bigint, p_limit integer default 10)
returns boolean language plpgsql security definer set search_path='' as $$
declare bucket timestamptz; accepted boolean;
begin
  if p_tg_id <= 0 or p_limit < 1 or p_limit > 10 then
    raise exception 'invalid_rate_limit_arguments';
  end if;
  bucket := to_timestamp(floor(extract(epoch from now()) / 300) * 300);
  insert into public.telegram_auth_rate_limits(tg_id, window_start, request_count)
    values(p_tg_id, bucket, 1)
    on conflict(tg_id, window_start) do update
      set request_count = public.telegram_auth_rate_limits.request_count + 1
      where public.telegram_auth_rate_limits.request_count < p_limit
    returning true into accepted;
  delete from public.telegram_auth_rate_limits where window_start < now() - interval '1 day';
  delete from public.telegram_auth_nonces where created_at < now() - interval '1 day';
  return coalesce(accepted, false);
end $$;

revoke all on public.telegram_auth_nonces, public.telegram_auth_rate_limits from anon, authenticated;
revoke execute on function public.consume_telegram_auth_rate_limit(bigint,integer) from public, anon, authenticated;
grant all on public.telegram_auth_nonces, public.telegram_auth_rate_limits to service_role;
grant execute on function public.consume_telegram_auth_rate_limit(bigint,integer) to service_role;
