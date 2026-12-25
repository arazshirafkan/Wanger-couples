-- Run in Supabase: SQL Editor -> New query -> Run.  Safe to run again after an update.
--
-- Security model
--   * No table can be read or written through the public API: RLS is on and there are no policies.
--   * The Mini App only calls the app_* functions. Each one verifies Telegram's signed initData, so
--     the caller's identity is proven, never taken from the URL or from the client.
--   * The bot calls the bot_* functions, which only the service role may execute.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ───────────────────────────── tables ─────────────────────────────
create table if not exists public.docs(
  couple text not null, coll text not null, id text not null,
  data jsonb not null default '{}', updated_at timestamptz not null default now(),
  primary key(couple, coll, id));
alter table public.docs add column if not exists author bigint;
alter table public.docs add column if not exists deleted boolean not null default false;
create index if not exists docs_changes on public.docs(couple, updated_at);

create table if not exists public.members(tg_id bigint primary key, couple text not null, name text);
alter table public.members add column if not exists lang text;
alter table public.members add column if not exists miss_at timestamptz;
create index if not exists members_couple on public.members(couple);

create table if not exists public.questions_sent(couple text, day date, q text, primary key(couple, day));
create table if not exists public.answers(couple text, day date, tg_id bigint, text text, primary key(couple, day, tg_id));

create table if not exists public.invites(
  code text primary key, couple text not null, created_by bigint not null,
  expires_at timestamptz not null default now() + interval '7 days');
create table if not exists public.outbox(
  id bigint generated always as identity primary key,
  tg_id bigint not null, from_id bigint not null, kind text not null,
  data jsonb not null, created_at timestamptz not null default now());
create table if not exists public.app_config(key text primary key, value text not null);

drop policy if exists couple_only on public.docs;  -- old model: whoever knew the link could read everything
alter table public.docs           enable row level security;
alter table public.members        enable row level security;
alter table public.questions_sent enable row level security;
alter table public.answers        enable row level security;
alter table public.invites        enable row level security;
alter table public.outbox         enable row level security;
alter table public.app_config     enable row level security;
revoke all on public.docs, public.members, public.questions_sent, public.answers,
              public.invites, public.outbox, public.app_config from anon, authenticated;

create or replace function public.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = clock_timestamp(); return new; end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before insert or update on public.docs
  for each row execute function public.touch();

-- ───────────────────────────── helpers ────────────────────────────
create or replace function private.urldecode(s text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(pg_catalog.convert_from(pg_catalog.decode(string_agg(
    case when m[1] ~ '^%[0-9a-fA-F]{2}$' then substr(m[1], 2)
         else pg_catalog.encode(pg_catalog.convert_to(m[1], 'UTF8'), 'hex') end, '' order by n), 'hex'), 'UTF8'), '')
  from pg_catalog.regexp_matches(replace(s, '+', ' '), '%[0-9a-fA-F]{2}|[^%]+|%', 'g') with ordinality as t(m, n)
$$;

-- Verifies Telegram initData and returns the signed user object.
-- https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
create or replace function private.auth(p_init text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare secret text; chk text; f jsonb;
begin
  select value into secret from public.app_config where key = 'webapp_secret';
  if secret is null then raise exception 'not_configured' using errcode = 'PT503'; end if;
  begin
    with kv as (
      select split_part(p, '=', 1) k, private.urldecode(substr(p, strpos(p, '=') + 1)) v
      from pg_catalog.string_to_table(p_init, '&') p where strpos(p, '=') > 0)
    select string_agg(k || '=' || v, E'\n' order by k collate "C") filter (where k <> 'hash'),
           jsonb_object_agg(k, v) into chk, f from kv;
    if f->>'hash' is distinct from pg_catalog.encode(extensions.hmac(
         pg_catalog.convert_to(chk, 'UTF8'), pg_catalog.decode(secret, 'hex'), 'sha256'), 'hex')
       or f->>'hash' is null or (f->>'user')::jsonb->>'id' is null then
      raise exception 'bad';
    end if;
  exception when others then
    raise exception 'bad_auth' using errcode = 'PT401';
  end;
  if to_timestamp((f->>'auth_date')::bigint) < now() - interval '24 hours' then
    raise exception 'expired' using errcode = 'PT401';
  end if;
  return (f->>'user')::jsonb;
end $$;

create or replace function private.lock_couple(p text) returns void language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p, 0)) $$;

-- The caller's membership; a first-time user gets a couple of their own.
create or replace function private.me(p_init text) returns public.members
language plpgsql set search_path = '' as $$
declare u jsonb := private.auth(p_init); m public.members;
begin
  select * into m from public.members where tg_id = (u->>'id')::bigint;
  if not found then
    insert into public.members(tg_id, couple, name)
      values ((u->>'id')::bigint, gen_random_uuid()::text, left(u->>'first_name', 64))
      on conflict (tg_id) do nothing;
    select * into m from public.members where tg_id = (u->>'id')::bigint;
  end if;
  return m;
end $$;

create or replace function private.dname(p_tg bigint) returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(d.data->>'nick', ''), nullif(d.data->>'name', ''), nullif(m.name, ''), '💞')
  from public.members m left join public.docs d
    on d.couple = m.couple and d.coll = 'meta' and d.id = 'u' || m.tg_id and not d.deleted
  where m.tg_id = p_tg $$;

create or replace function private.new_invite(m public.members) returns text
language plpgsql set search_path = '' as $$
declare c text;
begin
  perform private.lock_couple(m.couple);
  if (select count(*) from public.members where couple = m.couple) >= 2 then
    raise exception 'already_paired' using errcode = 'PT409';
  end if;
  delete from public.invites where expires_at < now();
  select code into c from public.invites
    where couple = m.couple and expires_at > now() + interval '1 day' limit 1;
  if c is null then
    c := pg_catalog.encode(extensions.gen_random_bytes(16), 'hex');
    insert into public.invites(code, couple, created_by) values (c, m.couple, m.tg_id);
  end if;
  return c;
end $$;

-- Who may write which row.
create or replace function private.check_target(m public.members, p_coll text, p_id text) returns void
language plpgsql stable set search_path = '' as $$
declare me text := m.tg_id::text; a bigint; ok boolean;
begin
  ok := case
    when p_coll in ('status', 'cycle', 'miss', 'note') then p_id = me
    when p_coll = 'meta' then p_id in ('couple', 'u' || me)
    when p_coll = 'streak' then p_id = 'couple'
    when p_coll in ('events', 'diary', 'snap', 'mood', 'act') then p_id ~ '^[A-Za-z0-9_-]{1,64}$'
    else false end;
  if ok and p_coll in ('diary', 'snap') then
    select coalesce(author, case when data->>'uid' ~ '^\d{1,18}$' then (data->>'uid')::bigint end) into a
      from public.docs where couple = m.couple and coll = p_coll and id = p_id;
    ok := a is null or a = m.tg_id;
  end if;
  if ok is not true then raise exception 'forbidden' using errcode = 'PT403'; end if;
end $$;

-- ───────────────────────── Mini App API ───────────────────────────
create or replace function public.app_load(p_init text, p_since float8 default 0, p_lang text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); t float8 := extract(epoch from clock_timestamp()) * 1000;
        p public.members; r jsonb; me text := m.tg_id::text;
begin
  if p_lang in ('fa', 'en') and p_lang is distinct from m.lang then
    update public.members set lang = p_lang where tg_id = m.tg_id;
    m.lang := p_lang;
  end if;
  select * into p from public.members where couple = m.couple and tg_id <> m.tg_id limit 1;
  -- A cycle its owner does not share, and picture bytes, never leave the server here.
  select coalesce(jsonb_agg(jsonb_build_object(
      'coll', d.coll, 'id', d.id, 'u', extract(epoch from d.updated_at) * 1000, 'author', d.author,
      'del', d.deleted or h.hidden,
      'data', case when d.deleted or h.hidden then '{}'::jsonb when d.coll = 'snap' then d.data - 'img' else d.data end)), '[]')
    into r
    from public.docs d
    cross join lateral (select d.coll = 'cycle' and d.id <> me and d.data->>'share' = 'false' as hidden) h
    where d.couple = m.couple
      and case when coalesce(p_since, 0) = 0 then not d.deleted and not h.hidden
               else d.updated_at > to_timestamp((p_since - 5000) / 1000) end;
  return jsonb_build_object('me', me, 'lang', m.lang, 'couple', m.couple, 'now', t, 'docs', r,
    'partner', case when p.tg_id is null then null else
      jsonb_build_object('id', p.tg_id::text, 'name', coalesce(private.dname(p.tg_id), p.name)) end,
    'bot', (select value from public.app_config where key = 'bot_username'));
end $$;

create or replace function public.app_put(p_init text, p_coll text, p_id text, p_data jsonb)
returns float8 language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); partner bigint; fresh boolean; ts timestamptz; note jsonb; k text := p_coll;
begin
  perform private.check_target(m, p_coll, p_id);
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'bad_data' using errcode = 'PT400'; end if;
  if octet_length(p_data::text) > (case p_coll when 'snap' then 600000 when 'meta' then 80000 else 20000 end) then
    raise exception 'too_large' using errcode = 'PT413';
  end if;
  fresh := not exists (select 1 from public.docs where couple = m.couple and coll = p_coll and id = p_id and not deleted);
  insert into public.docs(couple, coll, id, data, author) values (m.couple, p_coll, p_id, p_data, m.tg_id)
    on conflict (couple, coll, id) do update set data = excluded.data, deleted = false,
      author = coalesce(public.docs.author, excluded.author)
    returning updated_at into ts;

  if p_coll = 'snap' then  -- keep the newest 30
    update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = 'snap' and not deleted
      and id not in (select id from public.docs where couple = m.couple and coll = 'snap' and not deleted
                     order by updated_at desc limit 30);
  end if;

  select tg_id into partner from public.members where couple = m.couple and tg_id <> m.tg_id limit 1;
  if partner is null then return extract(epoch from ts) * 1000; end if;
  note := case
    when p_coll = 'status' then jsonb_build_object('emoji', p_data->'emoji', 'label', p_data->'label', 'act', p_data->'act')
    when p_coll = 'note' and coalesce(p_data->>'text', '') <> '' then jsonb_build_object('text', p_data->'text')
    when p_coll = 'miss' and (m.miss_at is null or m.miss_at < now() - interval '5 minutes')
      then jsonb_build_object('count', p_data->'count')
    when p_coll = 'snap' and fresh then jsonb_build_object('id', p_id, 'text', p_data->'text')
    when p_coll = 'diary' and fresh then jsonb_build_object('title', p_data->'title')
    when p_coll = 'events' and fresh and p_id not like 'bday\_%'
      then jsonb_build_object('title', p_data->'title', 'icon', p_data->'icon') end;
  if note is not null then
    if p_coll = 'miss' then update public.members set miss_at = now() where tg_id = m.tg_id; end if;
    if p_coll in ('status', 'note') then  -- only the latest one matters
      delete from public.outbox where tg_id = partner and from_id = m.tg_id and kind = k;
    end if;
    insert into public.outbox(tg_id, from_id, kind, data) values (partner, m.tg_id, p_coll, note);
  end if;
  return extract(epoch from ts) * 1000;
end $$;

create or replace function public.app_delete(p_init text, p_coll text, p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  perform private.check_target(m, p_coll, p_id);
  update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = p_coll and id = p_id;
end $$;

create or replace function public.app_snap(p_init text, p_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  return (select data->>'img' from public.docs where couple = m.couple and coll = 'snap' and id = p_id and not deleted);
end $$;

create or replace function public.app_invite(p_init text)
returns text language plpgsql security definer set search_path = '' as $$
begin return private.new_invite(private.me(p_init)); end $$;

-- Leaves the couple and erases everything this person wrote.
create or replace function public.app_leave(p_init text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); me text := m.tg_id::text;
begin
  perform private.lock_couple(m.couple);
  delete from public.members where tg_id = m.tg_id;
  delete from public.answers where tg_id = m.tg_id;
  delete from public.outbox where tg_id = m.tg_id or from_id = m.tg_id;
  delete from public.invites where couple = m.couple;
  if not exists (select 1 from public.members where couple = m.couple) then
    delete from public.docs where couple = m.couple;
    delete from public.questions_sent where couple = m.couple;
    delete from public.answers where couple = m.couple;
  else
    update public.docs set deleted = true, data = '{}' where couple = m.couple and not deleted and (
      (author = m.tg_id and not (coll in ('meta', 'streak') and id = 'couple')) or data->>'uid' = me
      or (coll in ('status', 'cycle', 'miss', 'note') and id = me) or (coll = 'meta' and id = 'u' || me)
      or (coll = 'events' and id = 'bday_' || me));
  end if;
end $$;

-- ───────────────────────────── bot API ────────────────────────────
create or replace function public.bot_setup(p_secret text, p_username text)
returns void language sql security definer set search_path = '' as $$
  insert into public.app_config(key, value) values ('webapp_secret', p_secret), ('bot_username', p_username)
  on conflict (key) do update set value = excluded.value $$;

-- /start. status: ready | joined | paired | invalid | self | full
create or replace function public.bot_start(p_tg bigint, p_name text, p_lang text default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members; i public.invites; st text := 'ready'; partner bigint; old text;
begin
  insert into public.members(tg_id, couple, name, lang) values (p_tg, gen_random_uuid()::text, left(p_name, 64), p_lang)
    on conflict (tg_id) do nothing;
  select * into m from public.members where tg_id = p_tg for update;
  select tg_id into partner from public.members where couple = m.couple and tg_id <> p_tg limit 1;
  if partner is not null then
    st := 'paired';
  elsif p_code is not null then
    select * into i from public.invites where code = p_code and expires_at > now();
    if i.code is null then st := 'invalid';
    elsif i.couple = m.couple then st := 'self';
    else
      -- lock both couples in a fixed order so that concurrent joins cannot make a trio or deadlock
      perform private.lock_couple(least(i.couple, m.couple));
      perform private.lock_couple(greatest(i.couple, m.couple));
      if (select count(*) from public.members where couple = i.couple) <> 1
         or (select count(*) from public.members where couple = m.couple) <> 1 then st := 'full';
      else
        st := 'joined'; old := m.couple;
        -- what they already filled in comes along; the inviter's shared rows win
        delete from public.docs d where d.couple = old and exists (
          select 1 from public.docs x where x.couple = i.couple and x.coll = d.coll and x.id = d.id and not x.deleted);
        delete from public.docs x where x.couple = i.couple and x.deleted and exists (
          select 1 from public.docs d where d.couple = old and x.coll = d.coll and x.id = d.id);
        update public.docs set couple = i.couple where couple = old;
        update public.members set couple = i.couple where tg_id = p_tg;
        delete from public.invites where couple in (old, i.couple);
        select tg_id into partner from public.members where couple = i.couple and tg_id <> p_tg limit 1;
      end if;
    end if;
  end if;
  select * into m from public.members where tg_id = p_tg;
  return jsonb_build_object('status', st, 'lang', m.lang, 'name', private.dname(p_tg),
    'partner', partner, 'partner_name', private.dname(partner),
    'partner_lang', (select lang from public.members where tg_id = partner),
    'invite', case when partner is null then private.new_invite(m) end);
end $$;

create or replace function public.bot_outbox() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.outbox where created_at < now() - interval '1 day';
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]') from (
    select o.id, o.tg_id, o.kind, o.data, m.lang, private.dname(o.from_id) as name, d.data->>'img' as img
    from public.outbox o join public.members m on m.tg_id = o.tg_id
    left join public.docs d on o.kind = 'snap' and d.couple = m.couple and d.coll = 'snap' and d.id = o.data->>'id'
    order by o.id limit 20) q);
end $$;

create or replace function public.bot_ack(p_id bigint) returns void
language sql security definer set search_path = '' as $$ delete from public.outbox where id = p_id $$;

-- Claims today's question for every pair that has not had it; returns the people to message.
create or replace function public.bot_question(p_day date, p_q text) returns jsonb
language sql security definer set search_path = '' as $$
  with fresh as (
    insert into public.questions_sent(couple, day, q)
      select couple, p_day, p_q from public.members group by couple having count(*) = 2
      on conflict do nothing returning couple)
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', m.tg_id, 'lang', m.lang)), '[]')
  from fresh join public.members m using (couple) $$;

-- Records an answer to the latest question since p_since. status: none | dup | saved | both
create or replace function public.bot_answer(p_tg bigint, p_text text, p_since date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members; d date; r jsonb;
begin
  select * into m from public.members where tg_id = p_tg;
  if not found then return '{"status":"none"}'; end if;
  perform private.lock_couple(m.couple);
  select max(day) into d from public.questions_sent where couple = m.couple and day >= p_since;
  if d is null then return '{"status":"none"}'; end if;
  insert into public.answers(couple, day, tg_id, text) values (m.couple, d, p_tg, p_text) on conflict do nothing;
  if not found then return '{"status":"dup"}'; end if;
  select jsonb_agg(jsonb_build_object('tg_id', x.tg_id, 'lang', x.lang, 'name', private.dname(x.tg_id), 'text', a.text))
    into r from public.members x join public.answers a on a.couple = x.couple and a.day = d and a.tg_id = x.tg_id
    where x.couple = m.couple;
  return jsonb_build_object('status', case when jsonb_array_length(r) = 2 then 'both' else 'saved' end,
    'answers', case when jsonb_array_length(r) = 2 then r end);
end $$;

-- Claims the day; null when the reminders of p_day were already handed out.
create or replace function public.bot_reminders(p_day date) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.app_config(key, value) values ('reminded', p_day::text)
    on conflict (key) do update set value = excluded.value where public.app_config.value < excluded.value;
  if not found then return null; end if;
  return (
    with pairs as (
      select couple, jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang, 'name', private.dname(tg_id))) ms
      from public.members group by couple having count(*) = 2)
    select coalesce(jsonb_agg(jsonb_build_object('coll', d.coll, 'id', d.id, 'data', d.data, 'members', p.ms)), '[]')
    from public.docs d join pairs p using (couple)
    where not d.deleted and (d.coll = 'events' or (d.coll = 'cycle' and d.data->>'share' is distinct from 'false')));
end $$;

-- ─────────────────────────── permissions ──────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' or (n.nspname = 'public' and (p.proname like 'app\_%' or p.proname like 'bot\_%' or p.proname = 'touch'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' and f.proname like 'app\_%' then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.nspname = 'public' and f.proname like 'bot\_%' then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
