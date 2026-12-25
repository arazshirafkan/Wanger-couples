-- Run in Supabase: SQL Editor -> New query -> Run.  Safe to run again after an update.
--
-- Security model
--   * An account is a Google sign-in (Supabase Auth). Telegram is an optional door to the same account,
--     so future Android, iOS and desktop apps use this API unchanged.
--   * No table can be read or written through the public API: RLS is on and there are no policies.
--   * Clients only call the app_* functions. The caller is proven either by a Supabase session (JWT) or by
--     Telegram's signed initData of a Telegram user who is linked to a Google account.
--   * The bot calls the bot_* functions, which only the service role may execute.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ───────────────────────────── tables ─────────────────────────────
create table if not exists public.members(
  id bigint generated always as identity (start with 1001) primary key,
  auth_id uuid not null unique, email text,
  tg_id bigint unique,
  couple text not null, name text, lang text,
  notify jsonb not null default '{}',       -- {"all":false} or {"<kind>":false} switches messages off
  miss_at timestamptz,
  created_at timestamptz not null default now());
alter table public.members
  add column if not exists seen_at timestamptz,                    -- last time the app was open
  add column if not exists chat_at timestamptz,                    -- last time the chat was open
  add column if not exists read_to bigint not null default 0;      -- newest message of the partner that was read
create index if not exists members_couple on public.members(couple);

create table if not exists public.docs(
  couple text not null, coll text not null, id text not null,
  data jsonb not null default '{}', author bigint, deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(couple, coll, id));
create index if not exists docs_changes on public.docs(couple, updated_at);

create table if not exists public.invites(
  code text primary key, couple text not null, expires_at timestamptz not null default now() + interval '7 days');
-- One-time codes that link a Google account to the Telegram user who presses Start with them.
create table if not exists public.link_codes(
  code text primary key, member bigint not null, expires_at timestamptz not null default now() + interval '15 minutes');
-- A Telegram user who opened an invite before signing in.
create table if not exists public.tg_pending(
  tg_id bigint primary key, code text not null, created_at timestamptz not null default now());
create table if not exists public.outbox(
  id bigint generated always as identity primary key,
  to_id bigint not null, from_id bigint not null, kind text not null,
  data jsonb not null, created_at timestamptz not null default now());
alter table public.outbox add column if not exists via text not null default 'tg';  -- tg: Telegram, push: the web app
-- The chat. Media is a data URL; the list carries only the thumbnail.
create table if not exists public.messages(
  id bigint generated always as identity primary key,
  couple text not null, author bigint not null, key text not null,   -- key: made by the client, so that a retry cannot send twice
  kind text not null, text text not null default '', thumb text, media text, secs int,
  deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(author, key));
create index if not exists messages_page on public.messages(couple, id);
create index if not exists messages_changes on public.messages(couple, updated_at);
-- Browsers that asked for notifications.
create table if not exists public.push_subs(
  endpoint text primary key, member bigint not null, p256dh text not null, auth text not null, created_at timestamptz not null default now());
create index if not exists push_subs_member on public.push_subs(member);
create table if not exists public.questions_sent(couple text, day date, q int, primary key(couple, day));
create table if not exists public.answers(couple text, day date, member bigint, text text, primary key(couple, day, member));
create table if not exists public.app_config(key text primary key, value text not null);
create table if not exists public.departures(at timestamptz not null default now(), reason text);  -- no personal data

do $$
declare t text;
begin
  foreach t in array array['members','docs','invites','link_codes','tg_pending','outbox','questions_sent','answers','app_config','departures','messages','push_subs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

create or replace function public.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = clock_timestamp(); return new; end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before insert or update on public.docs
  for each row execute function public.touch();
drop trigger if exists messages_touch on public.messages;
create trigger messages_touch before insert or update on public.messages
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
create or replace function private.tg_user(p_init text) returns jsonb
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


-- The signed-in account. p_init is Telegram's initData, or empty when a Supabase session is used.
create or replace function private.me(p_init text) returns public.members
language plpgsql set search_path = '' as $$
declare m public.members; uid uuid; g record;
begin
  if coalesce(p_init, '') <> '' then
    select * into m from public.members where tg_id = (private.tg_user(p_init)->>'id')::bigint;
    if m.id is null then raise exception 'google_required' using errcode = 'PT403'; end if;
    return m;
  end if;
  uid := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid;
  if uid is null then raise exception 'google_required' using errcode = 'PT401'; end if;
  select * into m from public.members where auth_id = uid;
  if m.id is null then
    -- only a Google identity makes an account, whatever other sign-in methods the project has enabled
    select identity_data->>'email' as email, coalesce(identity_data->>'given_name', identity_data->>'full_name', identity_data->>'name') as name
      into g from auth.identities where user_id = uid and provider = 'google' limit 1;
    if not found then raise exception 'google_required' using errcode = 'PT403'; end if;
    insert into public.members(auth_id, email, couple, name) values (uid, g.email, gen_random_uuid()::text, left(g.name, 64))
      on conflict (auth_id) do nothing;
    select * into m from public.members where auth_id = uid;
  end if;
  return m;
end $$;

create or replace function private.lock_couple(p text) returns void language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p, 0)) $$;

create or replace function private.partner(m public.members) returns public.members
language sql stable set search_path = '' as $$
  select * from public.members where couple = m.couple and id <> m.id limit 1 $$;

create or replace function private.dname(p_id bigint) returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(d.data->>'nick', ''), nullif(d.data->>'name', ''), nullif(m.name, ''), '💞')
  from public.members m left join public.docs d
    on d.couple = m.couple and d.coll = 'meta' and d.id = 'u' || m.id and not d.deleted
  where m.id = p_id $$;

create or replace function private.wants(p_notify jsonb, p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_notify->>'all', 'true') <> 'false' and coalesce(p_notify->>p_kind, 'true') <> 'false' $$;

-- Rows that one of the two keeps from the other.
create or replace function private.hidden(d public.docs, p_reader bigint) returns boolean
language sql immutable set search_path = '' as $$
  select (d.coll = 'log' and d.author is distinct from p_reader)
      or (d.coll = 'cycle' and d.id <> p_reader::text and d.data->>'share' is distinct from 'true')
      or (d.coll = 'events' and d.author is distinct from p_reader and d.data->>'surprise' is not distinct from 'true') $$;

-- Queues a message for every way the reader can be reached.
create or replace function private.tell(p_to public.members, p_from bigint, p_kind text, p_data jsonb) returns void
language sql set search_path = '' as $$
  insert into public.outbox(to_id, from_id, kind, data, via)
    select p_to.id, p_from, p_kind, p_data, v from unnest(array['tg', 'push']) v
    where case v when 'tg' then p_to.tg_id is not null else exists (select 1 from public.push_subs where member = p_to.id) end $$;

create or replace function private.new_invite(m public.members) returns text
language plpgsql set search_path = '' as $$
declare c text; b bytea;
begin
  perform private.lock_couple(m.couple);
  if (private.partner(m)).id is not null then raise exception 'already_paired' using errcode = 'PT409'; end if;
  delete from public.invites where expires_at < now();
  select code into c from public.invites where couple = m.couple and expires_at > now() + interval '1 day' limit 1;
  if c is null then  -- 12 characters that are easy to read out and type: 60 bits
    b := extensions.gen_random_bytes(12);
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', pg_catalog.get_byte(b, i) % 32 + 1, 1), '') into c from generate_series(0, 11) i;
    insert into public.invites(code, couple) values (c, m.couple);
  end if;
  return c;
end $$;

-- joined | paired | invalid | self | full
create or replace function private.join_couple(m public.members, p_code text) returns text
language plpgsql set search_path = '' as $$
declare i public.invites;
begin
  if (private.partner(m)).id is not null then return 'paired'; end if;
  select * into i from public.invites where code = upper(trim(p_code)) and expires_at > now();
  if i.code is null then return 'invalid'; end if;
  if i.couple = m.couple then return 'self'; end if;
  -- lock both couples in a fixed order so that concurrent joins cannot make a trio or deadlock
  perform private.lock_couple(least(i.couple, m.couple));
  perform private.lock_couple(greatest(i.couple, m.couple));
  if (select count(*) from public.members where couple = i.couple) <> 1
     or (select count(*) from public.members where couple = m.couple) <> 1 then return 'full'; end if;
  -- what they already filled in comes along; the inviter's shared rows win
  delete from public.docs d where d.couple = m.couple and exists (
    select 1 from public.docs x where x.couple = i.couple and x.coll = d.coll and x.id = d.id and not x.deleted);
  delete from public.docs x where x.couple = i.couple and x.deleted and exists (
    select 1 from public.docs d where d.couple = m.couple and x.coll = d.coll and x.id = d.id);
  update public.docs set couple = i.couple where couple = m.couple;
  update public.members set couple = i.couple where id = m.id;
  delete from public.invites where couple in (m.couple, i.couple);
  return 'joined';
end $$;

-- Who may write which row.
create or replace function private.check_target(m public.members, p_coll text, p_id text) returns void
language plpgsql stable set search_path = '' as $$
declare me text := m.id::text; d public.docs; ok boolean;
begin
  ok := case
    when p_coll in ('status', 'cycle', 'miss', 'note') then p_id = me
    when p_coll = 'log' then p_id ~ ('^' || me || '_[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    when p_coll = 'meta' then p_id in ('couple', 'u' || me)
    when p_coll = 'streak' then p_id = 'couple'
    when p_coll in ('events', 'diary', 'photo', 'snap', 'mood', 'act') then p_id ~ '^[A-Za-z0-9_-]{1,64}$'
    else false end;
  if ok then
    select * into d from public.docs where couple = m.couple and coll = p_coll and id = p_id;
    if d.id is not null and ((p_coll in ('diary', 'photo', 'snap') and d.author <> m.id) or private.hidden(d, m.id)) then ok := false; end if;
  end if;
  if ok is not true then raise exception 'forbidden' using errcode = 'PT403'; end if;
end $$;

-- ─────────────────────────── client API ───────────────────────────
create or replace function public.app_load(p_init text, p_since float8 default 0, p_lang text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); t float8 := extract(epoch from clock_timestamp()) * 1000;
        p public.members := private.partner(m); r jsonb;
begin
  if p_lang ~ '^[a-z]{2}$' and p_lang is distinct from m.lang then
    update public.members set lang = p_lang where id = m.id;
    m.lang := p_lang;
  end if;
  update public.members set seen_at = now() where id = m.id and (seen_at is null or seen_at < now() - interval '30 seconds');
  -- Hidden rows and picture bytes never leave the server here.
  select coalesce(jsonb_agg(jsonb_build_object(
      'coll', d.coll, 'id', d.id, 'u', extract(epoch from d.updated_at) * 1000, 'author', d.author, 'del', d.deleted or h.hidden,
      'data', case when d.deleted or h.hidden then '{}'::jsonb when d.coll = 'snap' then d.data - 'img' else d.data end)), '[]')
    into r
    from public.docs d cross join lateral (select private.hidden(d, m.id) as hidden) h
    where d.couple = m.couple and d.coll <> 'photo' and (d.coll <> 'log' or d.author = m.id)
      and case when coalesce(p_since, 0) = 0 then not d.deleted and not h.hidden
               else d.updated_at > to_timestamp((p_since - 5000) / 1000) end;
  return jsonb_build_object('me', m.id::text, 'lang', m.lang, 'name', m.name, 'email', m.email, 'telegram', m.tg_id is not null,
    'notify', m.notify, 'couple', m.couple, 'now', t, 'docs', r,
    'partner', case when p.id is not null then jsonb_build_object('id', p.id::text, 'name', private.dname(p.id)) end,
    'seen', extract(epoch from p.seen_at) * 1000,
    'unread', (select count(*) from public.messages where couple = m.couple and author <> m.id and id > m.read_to and not deleted),
    'push', (select value from public.app_config where key = 'vapid_public'),
    'bot', (select value from public.app_config where key = 'bot_username'));
end $$;

create or replace function public.app_put(p_init text, p_coll text, p_id text, p_data jsonb)
returns float8 language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members := private.partner(m); old public.docs;
        fresh boolean; ts timestamptz; msg jsonb; pref text := case p_coll when 'note' then 'status' else p_coll end; k text := p_coll;
begin
  perform private.check_target(m, p_coll, p_id);
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'bad_data' using errcode = 'PT400'; end if;
  if octet_length(p_data::text) > (case when p_coll in ('snap', 'photo') then 600000 when p_coll in ('meta', 'diary') then 80000 else 20000 end) then
    raise exception 'too_large' using errcode = 'PT413';
  end if;
  select * into old from public.docs where couple = m.couple and coll = p_coll and id = p_id and not deleted;
  fresh := old.id is null or old.data->>'surprise' is not distinct from 'true';  -- a revealed surprise is news to the partner
  if p_coll = 'status' then  -- the last five moods, oldest first
    p_data := p_data || jsonb_build_object('hist', (
      select jsonb_agg(e order by n) from (
        select e, n from jsonb_array_elements(coalesce(old.data->'hist', '[]') || jsonb_build_array(p_data->'emoji')) with ordinality x(e, n)
        order by n desc limit 5) y),
      'days', (  -- the mood of each of the last 35 days
      select coalesce(jsonb_object_agg(d, v), '{}') from (
        select d, v from jsonb_each(coalesce(old.data->'days', '{}') || case when p_data->>'day' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then jsonb_build_object(p_data->>'day', p_data->'label') else '{}' end) x(d, v) order by d desc limit 35) z));
  end if;
  insert into public.docs(couple, coll, id, data, author) values (m.couple, p_coll, p_id, p_data, m.id)
    on conflict (couple, coll, id) do update set data = excluded.data, deleted = false,
      author = case when public.docs.deleted then excluded.author else public.docs.author end
    returning updated_at into ts;

  if p_coll = 'snap' then  -- keep the newest 60
    update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = 'snap' and not deleted
      and id not in (select id from public.docs where couple = m.couple and coll = 'snap' and not deleted
                     order by updated_at desc limit 60);
  elsif p_coll = 'diary' then  -- photos that were taken out of the entry
    delete from public.docs where couple = m.couple and coll = 'photo' and data->>'of' = p_id
      and not coalesce(p_data->'photos', '[]') @> jsonb_build_array(jsonb_build_object('id', id));
  end if;

  if p.id is not null and private.wants(p.notify, pref) then
    msg := case
      when p_coll = 'status' then jsonb_build_object('emoji', p_data->'emoji', 'label', p_data->'label', 'act', p_data->'act')
      when p_coll = 'note' and coalesce(p_data->>'text', '') <> '' then jsonb_build_object('text', p_data->'text')
      when p_coll = 'miss' and (m.miss_at is null or m.miss_at < now() - interval '5 minutes') then jsonb_build_object('count', p_data->'count')
      when p_coll = 'snap' and fresh then jsonb_build_object('id', p_id, 'text', p_data->'text')
      when p_coll = 'diary' and fresh then jsonb_build_object('title', p_data->'title')
      when p_coll = 'cycle' and p_data->>'share' = 'true' and p_data->>'start' > coalesce(old.data->>'start', '')  -- it started now, not long ago
        and p_data->>'start' between to_char(now() - interval '3 days', 'YYYY-MM-DD') and to_char(now() + interval '1 day', 'YYYY-MM-DD') then '{}'::jsonb
      when p_coll = 'events' and fresh and p_id not like 'bday\_%' and p_data->>'surprise' is distinct from 'true'
        then jsonb_build_object('title', p_data->'title', 'icon', p_data->'icon') end;
  end if;
  if msg is not null then
    if p_coll = 'miss' then update public.members set miss_at = now() where id = m.id; end if;
    if p_coll in ('status', 'note') then  -- only the latest one matters
      delete from public.outbox where to_id = p.id and from_id = m.id and kind = k;
    end if;
    perform private.tell(p, m.id, p_coll, msg);
  end if;
  return extract(epoch from ts) * 1000;
end $$;

create or replace function public.app_delete(p_init text, p_coll text, p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  perform private.check_target(m, p_coll, p_id);
  update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = p_coll and id = p_id;
  if p_coll = 'diary' then
    delete from public.docs where couple = m.couple and coll = 'photo' and data->>'of' = p_id;
  elsif p_coll = 'cycle' then
    update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = 'log' and author = m.id and not deleted;
  end if;
end $$;

create or replace function public.app_image(p_init text, p_coll text, p_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  if p_coll = 'chat' then
    return (select media from public.messages where couple = m.couple and id::text = p_id and not deleted);
  end if;
  return (select data->>'img' from public.docs where couple = m.couple and coll = p_coll and p_coll in ('snap', 'photo') and id = p_id and not deleted);
end $$;

create or replace function public.app_invite(p_init text) returns text
language plpgsql security definer set search_path = '' as $$
begin return private.new_invite(private.me(p_init)); end $$;

create or replace function public.app_join(p_init text, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
begin return private.join_couple(private.me(p_init), p_code); end $$;

create or replace function public.app_notify(p_init text, p_notify jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  if jsonb_typeof(p_notify) is distinct from 'object' or octet_length(p_notify::text) > 500 then raise exception 'bad_data' using errcode = 'PT400'; end if;
  update public.members set notify = p_notify where id = m.id;
end $$;

-- The newest messages, what changed since p_since, or the page before p_before. p_read: the chat is on the screen.
create or replace function public.app_chat(p_init text, p_since float8 default 0, p_before bigint default null, p_read boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members := private.partner(m); t float8 := extract(epoch from clock_timestamp()) * 1000; r jsonb;
begin
  if p_read then
    update public.members set seen_at = now(), chat_at = now(), read_to = greatest(read_to, coalesce(
      (select max(id) from public.messages where couple = m.couple and author <> m.id), 0)) where id = m.id;
    delete from public.outbox where to_id = m.id and kind = 'chat';
  end if;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]') into r from (
    select id, author::text, kind, text, thumb, secs, key, extract(epoch from created_at) * 1000 as ts, deleted as del
    from public.messages where couple = m.couple and case
      when p_before is not null then id < p_before and not deleted
      when coalesce(p_since, 0) = 0 then not deleted
      else updated_at > to_timestamp((p_since - 5000) / 1000) end
    order by id desc limit case when p_before is null and p_since > 0 then 200 else 40 end) q;
  return jsonb_build_object('now', t, 'msgs', r, 'read', p.read_to, 'seen', extract(epoch from p.seen_at) * 1000);
end $$;

create or replace function public.app_send(p_init text, p_key text, p_kind text, p_text text default '', p_thumb text default null, p_media text default null, p_secs int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members; x public.messages;
begin
  perform private.lock_couple(m.couple);  -- against a partner who disconnects right now
  select * into m from public.members where id = m.id;
  p := private.partner(m);
  if p.id is null then raise exception 'no_partner' using errcode = 'PT409'; end if;
  if (case p_kind when 'text' then length(trim(p_text)) between 1 and 4000 and p_media is null and p_thumb is null
        when 'photo' then p_media like 'data:image/jpeg;base64,%' and p_thumb like 'data:image/jpeg;base64,%'
        when 'voice' then p_media ~ '^data:audio/(mp4|webm|ogg)[;,]' and p_thumb is null and p_secs between 0 and 300 end) is not true
     or length(p_key) not between 1 and 40 or length(p_text) > 4000 then
    raise exception 'bad_data' using errcode = 'PT400';
  end if;
  if octet_length(p_media) > 900000 or octet_length(p_thumb) > 30000 then raise exception 'too_large' using errcode = 'PT413'; end if;
  insert into public.messages(couple, author, key, kind, text, thumb, media, secs)
    values (m.couple, m.id, p_key, p_kind, coalesce(p_text, ''), p_thumb, p_media, p_secs)
    on conflict (author, key) do nothing returning * into x;
  if x.id is null then
    select * into x from public.messages where author = m.id and key = p_key;
  elsif private.wants(p.notify, 'chat') and coalesce(p.chat_at, '-infinity') < now() - interval '8 seconds' then
    perform private.tell(p, m.id, 'chat', jsonb_build_object('id', x.id, 'type', p_kind, 'text', x.text));
  end if;
  return jsonb_build_object('id', x.id, 'ts', extract(epoch from x.created_at) * 1000);
end $$;

create or replace function public.app_unsend(p_init text, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  update public.messages set deleted = true, text = '', thumb = null, media = null where id = p_id and author = m.id and couple = m.couple;
  delete from public.outbox where from_id = m.id and kind = 'chat' and data->>'id' = p_id::text;
end $$;

-- p_sub: PushSubscription.toJSON(). Only the browsers' own push services: the bot sends requests to this address.
create or replace function public.app_push(p_init text, p_sub jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); e text := p_sub->>'endpoint';
begin
  if (e ~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))/' and length(e) < 1500
      and p_sub->'keys'->>'p256dh' ~ '^[A-Za-z0-9_=-]{80,100}$' and p_sub->'keys'->>'auth' ~ '^[A-Za-z0-9_=-]{20,30}$') is not true then
    raise exception 'bad_data' using errcode = 'PT400';
  end if;
  insert into public.push_subs(endpoint, member, p256dh, auth) values (e, m.id, p_sub->'keys'->>'p256dh', p_sub->'keys'->>'auth')
    on conflict (endpoint) do update set member = excluded.member, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from public.push_subs where member = m.id and endpoint not in (
    select endpoint from public.push_subs where member = m.id order by created_at desc limit 10);
end $$;
create or replace function public.app_push_off(p_init text, p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin delete from public.push_subs where endpoint = p_endpoint and member = m.id; end $$;

-- Separates the two. Each keeps what they wrote; what belonged to the couple is deleted.
create or replace function public.app_unpair(p_init text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members; a text := gen_random_uuid()::text; b text := gen_random_uuid()::text;
begin
  perform private.lock_couple(m.couple);
  select * into m from public.members where id = m.id;
  p := private.partner(m);
  if p.id is null then return; end if;
  delete from public.docs where couple = m.couple and (deleted or (coll in ('meta', 'streak') and id = 'couple'));
  delete from public.messages where couple = m.couple;
  delete from public.answers where couple = m.couple;
  delete from public.questions_sent where couple = m.couple;
  delete from public.outbox where to_id in (m.id, p.id);
  -- Both get a new couple, so that both apps start from a clean copy.
  update public.docs set couple = case when author = m.id then a else b end where couple = m.couple;
  update public.members set couple = case when id = m.id then a else b end where couple = m.couple;
end $$;

-- After Google sign-in: the code that the person's Telegram hands to the bot.
create or replace function public.app_link(p_init text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); c text := pg_catalog.encode(extensions.gen_random_bytes(16), 'hex');
begin
  delete from public.link_codes where member = m.id or expires_at < now();
  insert into public.link_codes(code, member) values (c, m.id);
  return jsonb_build_object('code', c, 'bot', (select value from public.app_config where key = 'bot_username'));
end $$;

-- Logs Telegram out. The account and its data stay with the Google account.
create or replace function public.app_unlink(p_init text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin update public.members set tg_id = null where id = m.id; end $$;

-- Leaves the couple and erases the account and everything this person wrote.
create or replace function public.app_erase(p_init text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); me text := m.id::text;
begin
  perform private.lock_couple(m.couple);
  delete from public.members where id = m.id;
  delete from public.answers where member = m.id;
  delete from public.outbox where to_id = m.id or from_id = m.id;
  delete from public.link_codes where member = m.id;
  delete from public.push_subs where member = m.id;
  delete from public.invites where couple = m.couple;
  if not exists (select 1 from public.members where couple = m.couple) then
    delete from public.docs where couple = m.couple;
    delete from public.questions_sent where couple = m.couple;
    delete from public.answers where couple = m.couple;
    delete from public.messages where couple = m.couple;
  else
    update public.messages set deleted = true, text = '', thumb = null, media = null where couple = m.couple and author = m.id;
    delete from public.docs where couple = m.couple and coll = 'photo' and author = m.id;
    update public.docs set deleted = true, data = '{}' where couple = m.couple and not deleted
      and author = m.id and not (coll in ('meta', 'streak') and id = 'couple');
  end if;
  insert into public.departures(reason) values (case when p_reason ~ '^[a-z]{1,20}$' then p_reason end);
  delete from auth.users where id = m.auth_id;
end $$;

-- ───────────────────────────── bot API ────────────────────────────
create or replace function public.bot_setup(p_secret text, p_username text)
returns void language sql security definer set search_path = '' as $$
  insert into public.app_config(key, value) values ('webapp_secret', p_secret), ('bot_username', p_username)
  on conflict (key) do update set value = excluded.value $$;

-- The key pair that signs web notifications. The first one stays: a new one would invalidate every subscription.
create or replace function public.bot_vapid(p_private text, p_public text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.app_config where key = 'vapid_private') then
    insert into public.app_config(key, value) values ('vapid_private', p_private), ('vapid_public', p_public);
  end if;
  return (select value from public.app_config where key = 'vapid_private');
end $$;
create or replace function public.bot_push_gone(p_endpoint text) returns void
language sql security definer set search_path = '' as $$ delete from public.push_subs where endpoint = p_endpoint $$;
create or replace function private.subs(p_member bigint) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object('p256dh', p256dh, 'auth', auth))), '[]')
  from public.push_subs where member = p_member $$;

create or replace function private.start_info(m public.members, p_status text) returns jsonb
language plpgsql set search_path = '' as $$
declare p public.members;
begin
  select * into m from public.members where id = m.id;
  p := private.partner(m);
  return jsonb_build_object('status', p_status, 'lang', m.lang, 'name', private.dname(m.id),
    'partner', p.tg_id, 'partner_name', private.dname(p.id), 'partner_lang', p.lang,
    'invite', case when p.id is null then private.new_invite(m) end);
end $$;

-- /start. status: login | ready | joined | paired | invalid | self | full
create or replace function public.bot_start(p_tg bigint, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members;
begin
  select * into m from public.members where tg_id = p_tg;
  if m.id is null then
    delete from public.tg_pending where created_at < now() - interval '7 days';
    if p_code is not null then
      insert into public.tg_pending(tg_id, code) values (p_tg, left(p_code, 64))
        on conflict (tg_id) do update set code = excluded.code, created_at = now();
    end if;
    return '{"status":"login"}';
  end if;
  return private.start_info(m, case when p_code is not null then private.join_couple(m, p_code)
    when (private.partner(m)).id is not null then 'paired' else 'ready' end);
end $$;

-- Which Google account a link code belongs to, masked, so that the person can confirm it.
create or replace function public.bot_link_info(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select left(m.email, 2) || '•••' || substr(m.email, strpos(m.email, '@'))
  from public.link_codes c join public.members m on m.id = c.member where c.code = p_code and c.expires_at > now() $$;

create or replace function public.bot_link(p_tg bigint, p_code text, p_lang text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members; v text; st text;
begin
  delete from public.link_codes where code = p_code and expires_at > now() returning member into m.id;
  if m.id is null then return '{"status":"expired"}'; end if;
  update public.members set tg_id = null where tg_id = p_tg and id <> m.id;
  update public.members set tg_id = p_tg, lang = coalesce(lang, p_lang) where id = m.id returning * into m;
  delete from public.tg_pending where tg_id = p_tg returning code into v;
  st := case when v is not null then private.join_couple(m, v) when (private.partner(m)).id is not null then 'paired' else 'ready' end;
  return private.start_info(m, st);
end $$;

drop function if exists public.bot_outbox();
create or replace function public.bot_outbox(p_via text default 'tg') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.outbox where created_at < now() - interval '1 day';
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]') from (
    select o.id, m.tg_id, o.kind, o.data, m.lang, private.dname(o.from_id) as name, d.data->>'img' as img,
      case when p_via = 'push' then private.subs(m.id) end as subs
    from public.outbox o join public.members m on m.id = o.to_id and (p_via = 'push' or m.tg_id is not null)
    left join public.docs d on o.kind = 'snap' and p_via = 'tg' and d.couple = m.couple and d.coll = 'snap' and d.id = o.data->>'id'
    where o.via = p_via order by o.id limit 20) q);
end $$;

create or replace function public.bot_ack(p_id bigint) returns void
language sql security definer set search_path = '' as $$ delete from public.outbox where id = p_id $$;

-- Claims today's question for every pair that has not had it; returns the people to message.
create or replace function public.bot_question(p_day date, p_q int) returns jsonb
language sql security definer set search_path = '' as $$
  with fresh as (
    insert into public.questions_sent(couple, day, q)
      select couple, p_day, p_q from public.members group by couple
        having count(*) = 2 and bool_and(tg_id is not null and private.wants(notify, 'question'))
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
  if d is null then return jsonb_build_object('status', 'none', 'lang', m.lang); end if;
  insert into public.answers(couple, day, member, text) values (m.couple, d, m.id, p_text) on conflict do nothing;
  if not found then return jsonb_build_object('status', 'dup', 'lang', m.lang); end if;
  select jsonb_agg(jsonb_build_object('tg_id', x.tg_id, 'lang', x.lang, 'name', private.dname(x.id), 'text', a.text))
    into r from public.members x join public.answers a on a.couple = x.couple and a.day = d and a.member = x.id
    where x.couple = m.couple;
  return jsonb_build_object('lang', m.lang, 'status', case when jsonb_array_length(r) = 2 then 'both' else 'saved' end,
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
    select coalesce(jsonb_agg(jsonb_build_object('coll', d.coll, 'id', d.id, 'data', d.data, 'tg_id', m.tg_id, 'lang', m.lang,
      'subs', private.subs(m.id), 'own', d.coll = 'cycle' and d.id = m.id::text,
      'owner', case when d.coll = 'cycle' then private.dname(d.author) when d.id = 'bday_' || d.author then private.dname(d.author) end)), '[]')
    from public.docs d join public.members m using (couple)
    where not d.deleted and (m.tg_id is not null or exists (select 1 from public.push_subs where member = m.id)) and not private.hidden(d, m.id)
      and ((d.coll = 'events' and private.wants(m.notify, 'reminder')) or (d.coll = 'cycle' and private.wants(m.notify, 'cycle'))));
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
