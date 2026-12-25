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
  add column if not exists read_to bigint not null default 0,      -- newest message of the partner that was read
  add column if not exists tz text,                                -- IANA time zone of the device that was used last
  add column if not exists reminded date,                          -- local day whose reminders were handed out
  add column if not exists handle text,                            -- made-up name in the circles; set once the rules were accepted
  add column if not exists face text,
  add column if not exists banned boolean not null default false,  -- from the circles
  add column if not exists spicy int not null default 0,           -- chosen level of the 18+ cards, 0: off; nobody else is told
  add column if not exists pilled date;                            -- local day of the last pill reminder
create unique index if not exists members_handle on public.members(lower(handle));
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
create index if not exists messages_author on public.messages(author, created_at);
create index if not exists messages_page on public.messages(couple, id);
create index if not exists messages_changes on public.messages(couple, updated_at);
-- Browsers that asked for notifications.
create table if not exists public.push_subs(
  endpoint text primary key, member bigint not null, p256dh text not null, auth text not null, created_at timestamptz not null default now());
create index if not exists push_subs_member on public.push_subs(member);
create table if not exists public.questions_sent(couple text, day date, q int, primary key(couple, day));
alter table public.questions_sent add column if not exists asked boolean not null default false;  -- the bot has announced it
create table if not exists public.answers(couple text, day date, member bigint, text text, primary key(couple, day, member));
create table if not exists public.app_config(key text primary key, value text not null);
create table if not exists public.departures(at timestamptz not null default now(), reason text);  -- no personal data
-- The women's circles. Topic rooms exist once per language; small circles have an owner and a code.
create table if not exists public.circles(
  id bigint generated always as identity primary key,
  topic text, lang text, name text, about text, owner bigint, code text unique, created_at timestamptz not null default now(),
  unique(topic, lang));
create table if not exists public.circle_members(
  circle bigint not null references public.circles on delete cascade, member bigint not null, primary key(circle, member));
create index if not exists circle_members_member on public.circle_members(member);
create table if not exists public.posts(
  id bigint generated always as identity primary key,
  circle bigint not null references public.circles on delete cascade,
  parent bigint references public.posts on delete cascade,             -- a reply belongs to a post
  author bigint not null, text text not null,
  hidden boolean not null default false,                               -- reported by several people, waits for a moderator
  reviewed boolean not null default false,                             -- a moderator decided to keep it
  created_at timestamptz not null default now());
create index if not exists posts_page on public.posts(circle, id) where parent is null;
create index if not exists posts_replies on public.posts(parent, id);
create index if not exists posts_author on public.posts(author, created_at);
create table if not exists public.hearts(
  post bigint not null references public.posts on delete cascade, member bigint not null, primary key(post, member));
create table if not exists public.reports(
  post bigint not null references public.posts on delete cascade, member bigint not null, reason text not null,
  told boolean not null default false, created_at timestamptz not null default now(), primary key(post, member));
-- The weekly poll. Only totals are ever shown, apart from the partner's own choice.
create table if not exists public.poll_votes(week date not null, member bigint not null, choice int not null, primary key(week, member));
-- The 18+ cards of the bot (bot/spicy.json): {language: [[romantic], [playful], [hot]]}. They leave the server only through app_spicy.
create table if not exists public.spicy_cards(lang text primary key, levels jsonb not null);
create table if not exists public.blocks(member bigint not null, other bigint not null, primary key(member, other));

do $$
declare t text;
begin
  foreach t in array array['members','docs','invites','link_codes','tg_pending','outbox','questions_sent','answers','app_config','departures','messages','push_subs',
    'circles','circle_members','posts','hearts','reports','blocks','poll_votes','spicy_cards'] loop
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

-- Rows that one of the two keeps from the other. priv: a person's own settings; mood and cycle follow its switches.
create or replace function private.hidden(d public.docs, p_reader bigint) returns boolean
language sql stable set search_path = '' as $$
  select case
    when d.author is not distinct from p_reader then false
    when d.coll in ('log', 'priv') then true
    when d.coll = 'events' then d.data->>'surprise' is not distinct from 'true'
    when d.coll in ('status', 'cycle', 'body') then (d.coll = 'cycle' and d.data->>'share' is distinct from 'true')
      or exists (select 1 from public.docs v where v.couple = d.couple and v.coll = 'priv' and v.id = d.author::text and not v.deleted
        and (v.data->>'paused' = 'true' or (d.coll = 'status' and v.data->>'mood' = 'false')))
    when d.coll = 'quiz' then not exists (select 1 from public.docs v where v.couple = d.couple and v.coll = 'quiz'  -- answer first, then look
      and v.id = split_part(d.id, '_', 1) || '_' || p_reader and not v.deleted)
    else false end $$;

-- Queues a message for every way the reader can be reached.
create or replace function private.tell(p_to public.members, p_from bigint, p_kind text, p_data jsonb) returns void
language sql set search_path = '' as $$
  insert into public.outbox(to_id, from_id, kind, data, via)
    select p_to.id, p_from, p_kind, p_data, v from unnest(array['tg', 'push']) v
    where case v when 'tg' then p_to.tg_id is not null else exists (select 1 from public.push_subs where member = p_to.id) end $$;

-- 12 characters that are easy to read out and type: 60 bits
create or replace function private.code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', pg_catalog.get_byte(b, i) % 32 + 1, 1), '')
  from (select extensions.gen_random_bytes(12) b) r, generate_series(0, 11) i $$;

-- The date and hour where this person is.
create or replace function private.local(p_tz text) returns timestamp
language sql stable set search_path = '' as $$ select now() at time zone coalesce(p_tz, 'UTC') $$;

create or replace function private.too_many(p_yes boolean) returns void
language plpgsql set search_path = '' as $$
begin if p_yes then raise exception 'too_many' using errcode = 'PT429'; end if; end $$;

-- Today's question of a couple. Both see the same one, on the day of whoever joined first.
create or replace function private.question(p_couple text) returns public.questions_sent
language plpgsql set search_path = '' as $$
declare d date; r public.questions_sent;
begin
  select private.local(tz)::date into d from public.members where couple = p_couple order by id limit 1;
  select * into r from public.questions_sent where couple = p_couple and day = d;
  if not found then
    insert into public.questions_sent(couple, day, q) values (p_couple, d, (d - date '2000-01-01') % 30) on conflict do nothing;
    select * into r from public.questions_sent where couple = p_couple and day = d;
  end if;
  return r;
end $$;

-- status: none | dup | saved | both
create or replace function private.give_answer(m public.members, p_text text) returns jsonb
language plpgsql set search_path = '' as $$
declare p public.members := private.partner(m); q public.questions_sent; o text;
begin
  if p.id is null then return '{"status":"none"}'; end if;
  perform private.lock_couple(m.couple);
  q := private.question(m.couple);
  insert into public.answers(couple, day, member, text) values (m.couple, q.day, m.id, left(trim(p_text), 2000)) on conflict do nothing;
  if not found then return '{"status":"dup"}'; end if;
  select text into o from public.answers where couple = m.couple and day = q.day and member = p.id;
  if private.wants(p.notify, 'question') then
    perform private.tell(p, m.id, case when o is null then 'answered' else 'both' end, jsonb_build_object('text', case when o is not null then left(trim(p_text), 2000) end));
  end if;
  return jsonb_build_object('status', case when o is null then 'saved' else 'both' end, 'name', private.dname(p.id), 'text', o);
end $$;

create or replace function private.new_invite(m public.members) returns text
language plpgsql set search_path = '' as $$
declare c text;
begin
  perform private.lock_couple(m.couple);
  if (private.partner(m)).id is not null then raise exception 'already_paired' using errcode = 'PT409'; end if;
  delete from public.invites where expires_at < now();
  select code into c from public.invites where couple = m.couple and expires_at > now() + interval '1 day' limit 1;
  if c is null then
    c := private.code();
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
  update public.members set spicy = 0 where couple = i.couple;  -- a yes is meant for one person
  delete from public.invites where couple in (m.couple, i.couple);
  return 'joined';
end $$;

-- Who may write which row.
create or replace function private.check_target(m public.members, p_coll text, p_id text) returns void
language plpgsql stable set search_path = '' as $$
declare me text := m.id::text; d public.docs; ok boolean;
begin
  ok := case
    when p_coll in ('status', 'cycle', 'miss', 'note', 'priv', 'body', 'place') then p_id = me
    when p_coll = 'quiz' then p_id in ('know1_' || me, 'know2_' || me, 'love_' || me, 'likely_' || me, 'rather_' || me)
    when p_coll = 'game' then p_id in ('ttt', 'chal')  -- both write these
    when p_coll = 'log' then p_id ~ ('^' || me || '_[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    when p_coll = 'meta' then p_id in ('couple', 'u' || me)
    when p_coll = 'streak' then p_id = 'couple'
    when p_coll in ('events', 'diary', 'photo', 'snap', 'mood', 'act', 'wish', 'letter', 'need') then p_id ~ '^[A-Za-z0-9_-]{1,64}$'
    else false end;
  if ok then
    select * into d from public.docs where couple = m.couple and coll = p_coll and id = p_id;
    if d.id is not null and ((p_coll in ('diary', 'photo', 'snap', 'letter', 'need') and d.author <> m.id) or private.hidden(d, m.id)) then ok := false; end if;
  end if;
  if ok is not true then raise exception 'forbidden' using errcode = 'PT403'; end if;
end $$;

-- May this person see the 18+ cards at all? The owner's switch, then the country, then the age of both.
create or replace function private.spicy_on(m public.members, p public.members) returns boolean
language plpgsql stable set search_path = '' as $$
declare country text;
begin
  if p.id is null or not exists (select 1 from public.app_config where key = 'spicy' and value = 'on') then return false; end if;
  country := upper(nullif(current_setting('request.headers', true), '')::jsonb->>'cf-ipcountry');  -- set by the network, not by the visitor
  if country is null or country !~ '^[A-Z]{2}$' or country = 'XX'
    or country = any(string_to_array((select value from public.app_config where key = 'spicy_block'), ' ')) then return false; end if;
  return 2 = (select count(*) from public.docs where couple = m.couple and coll = 'meta' and id in ('u' || m.id, 'u' || p.id) and not deleted
    and case when data->>'bday' ~ '^\d{4}-\d\d-\d\d$' then data->>'bday' <= to_char(now() - interval '18 years', 'YYYY-MM-DD') end);
end $$;

-- ─────────────────────────── client API ───────────────────────────
create or replace function public.app_load(p_init text, p_since float8 default 0, p_lang text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); t float8 := extract(epoch from clock_timestamp()) * 1000;
        p public.members := private.partner(m); r jsonb; q public.questions_sent; mine text; other text;
begin
  if p_lang ~ '^[a-z]{2}$' and p_lang is distinct from m.lang then
    update public.members set lang = p_lang where id = m.id;
    m.lang := p_lang;
  end if;
  update public.members set seen_at = now() where id = m.id and (seen_at is null or seen_at < now() - interval '30 seconds');
  -- Hidden rows and picture bytes never leave the server here.
  select coalesce(jsonb_agg(jsonb_build_object(
      'coll', d.coll, 'id', d.id, 'u', extract(epoch from d.updated_at) * 1000, 'author', d.author, 'del', d.deleted or h.hidden,
      'data', case when d.deleted or h.hidden then '{}'::jsonb when d.coll = 'snap' then d.data - 'img'
        when d.coll = 'letter' and d.author <> m.id then d.data - 'text' else d.data end)), '[]')
    into r
    from public.docs d cross join lateral (select private.hidden(d, m.id) as hidden) h
    where d.couple = m.couple and d.coll <> 'photo' and (d.coll not in ('log', 'priv') or d.author = m.id)
      and case when coalesce(p_since, 0) = 0 then not d.deleted and not h.hidden
               else d.updated_at > to_timestamp((p_since - 5000) / 1000) end;
  if p.id is not null then
    q := private.question(m.couple);
    select text into mine from public.answers where couple = m.couple and day = q.day and member = m.id;
    select text into other from public.answers where couple = m.couple and day = q.day and member = p.id;
  end if;
  return jsonb_build_object('me', m.id::text, 'lang', m.lang, 'tz', m.tz,
    'spicy', private.spicy_on(m, p),
    'circle', not m.banned and exists (select 1 from public.app_config where key = 'community' and value = 'on'),
    'question', case when p.id is not null then jsonb_build_object('day', q.day, 'q', q.q, 'mine', mine,
      'ready', other is not null, 'theirs', case when mine is not null then other end) end, 'name', m.name, 'email', m.email, 'telegram', m.tg_id is not null,
    'notify', m.notify, 'couple', m.couple, 'now', t, 'docs', r,
    'partner', case when p.id is not null then jsonb_build_object('id', p.id::text, 'name', private.dname(p.id), 'tz', p.tz) end,
    'seen', extract(epoch from p.seen_at) * 1000,
    'unread', (select count(*) from public.messages where couple = m.couple and author <> m.id and id > m.read_to and not deleted),
    'push', (select value from public.app_config where key = 'vapid_public'),
    'bot', (select value from public.app_config where key = 'bot_username'));
end $$;

create or replace function private.put(m public.members, p_coll text, p_id text, p_data jsonb) returns float8
language plpgsql set search_path = '' as $$
declare p public.members := private.partner(m); old public.docs; cur public.docs; fresh boolean; msg jsonb; k text := p_coll;
        pref text := case when p_coll = 'note' then 'status' when p_coll = 'body' then 'cycle' when p_coll in ('letter', 'quiz', 'wish', 'game') then 'duo' else p_coll end;
begin
  perform private.check_target(m, p_coll, p_id);
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'bad_data' using errcode = 'PT400'; end if;
  if octet_length(p_data::text) > (case when p_coll in ('snap', 'photo') then 600000 when p_coll in ('meta', 'diary') then 80000 else 20000 end) then
    raise exception 'too_large' using errcode = 'PT413';
  end if;
  if p_coll = 'meta' and p_id <> 'couple' and p_data->>'bday' > to_char(now() - interval '16 years', 'YYYY-MM-DD') then
    raise exception 'too_young' using errcode = 'PT403';
  end if;
  select * into old from public.docs where couple = m.couple and coll = p_coll and id = p_id and not deleted;
  if p_coll = 'need' or (p_coll = 'letter' and old.id is not null) then raise exception 'forbidden' using errcode = 'PT403'; end if;  -- sealed is sealed
  if p_coll = 'letter' and (length(p_data->>'text') between 1 and 6000 and p_data->>'open' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      and p_data->>'open' > private.local(m.tz)::date::text) is not true then
    raise exception 'bad_data' using errcode = 'PT400';
  end if;
  if old.id is null and p_coll in ('events', 'diary', 'photo', 'mood', 'act', 'snap', 'wish', 'letter') then  -- nobody can fill the database
    perform private.too_many((select count(*) >= case p_coll when 'photo' then 600 when 'snap' then 1000 when 'diary' then 2000 when 'events' then 500 when 'wish' then 400 when 'letter' then 200 else 100 end
        or count(*) filter (where updated_at > now() - interval '1 day') >= 80
      from public.docs where couple = m.couple and coll = p_coll and (not deleted or (p_coll = 'snap' and updated_at > now() - interval '1 day'))));
  end if;
  fresh := old.id is null or old.data->>'surprise' is not distinct from 'true';  -- a revealed surprise is news to the partner
  if p_coll = 'status' then  -- the last five moods, oldest first
    p_data := p_data || jsonb_build_object('hist', (
      select jsonb_agg(e order by n) from (
        select e, n from jsonb_array_elements(coalesce(old.data->'hist', '[]') || jsonb_build_array(p_data->'emoji')) with ordinality x(e, n)
        order by n desc limit 5) y),
      'days', (  -- the mood of each day, for a little over a year
      select coalesce(jsonb_object_agg(d, v), '{}') from (
        select d, v from jsonb_each(coalesce(old.data->'days', '{}') || case when p_data->>'day' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then jsonb_build_object(p_data->>'day', p_data->'label') else '{}' end) x(d, v) order by d desc limit 400) z));
  end if;
  insert into public.docs(couple, coll, id, data, author) values (m.couple, p_coll, p_id, p_data, m.id)
    on conflict (couple, coll, id) do update set data = excluded.data, deleted = false,
      author = case when public.docs.deleted then excluded.author else public.docs.author end
    returning * into cur;

  if p_coll = 'snap' then  -- keep the newest 60
    update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = 'snap' and not deleted
      and id not in (select id from public.docs where couple = m.couple and coll = 'snap' and not deleted
                     order by updated_at desc limit 60);
  elsif p_coll = 'diary' then  -- photos that were taken out of the entry
    delete from public.docs where couple = m.couple and coll = 'photo' and data->>'of' = p_id
      and not coalesce(p_data->'photos', '[]') @> jsonb_build_array(jsonb_build_object('id', id));
  elsif p_coll = 'priv' then  -- what the partner may see has changed: sync those rows again
    if (p_data->'paused', p_data->'mood') is distinct from (old.data->'paused', old.data->'mood') then
      update public.docs set deleted = deleted where couple = m.couple and author = m.id and coll in ('status', 'cycle', 'body');
      delete from public.outbox where from_id = m.id and kind in ('status', 'cycle', 'body');
    end if;
  elsif p_coll = 'quiz' and old.id is null then
    update public.docs set deleted = deleted where couple = m.couple and coll = 'quiz' and id = split_part(p_id, '_', 1) || '_' || p.id;
  end if;

  if p.id is not null and private.wants(p.notify, pref) and not private.hidden(cur, p.id) then
    msg := case
      when p_coll = 'status' then jsonb_build_object('emoji', p_data->'emoji', 'label', p_data->'label', 'act', p_data->'act', 'say', left(p_data->>'say', 200))
      when p_coll = 'note' and coalesce(p_data->>'text', '') <> '' then jsonb_build_object('text', p_data->'text')
      when p_coll = 'miss' and (m.miss_at is null or m.miss_at < now() - interval '5 minutes') then jsonb_build_object('count', p_data->'count')
      when p_coll = 'snap' and fresh then jsonb_build_object('id', p_id, 'text', p_data->'text')
      when p_coll = 'diary' and fresh then jsonb_build_object('title', p_data->'title')
      when p_coll = 'cycle' and p_data->>'share' = 'true' and p_data->>'start' > coalesce(old.data->>'start', '')  -- it started now, not long ago
        and p_data->>'start' between to_char(now() - interval '3 days', 'YYYY-MM-DD') and to_char(now() + interval '1 day', 'YYYY-MM-DD') then '{}'::jsonb
      when p_coll = 'events' and fresh and p_id not like 'bday\_%' and p_data->>'surprise' is distinct from 'true'
        then jsonb_build_object('title', p_data->'title', 'icon', p_data->'icon')
      when p_coll = 'body' and p_data->>'day' is distinct from old.data->>'day' and jsonb_typeof(p_data->'sym') = 'array' then jsonb_build_object('sym', p_data->'sym')
      when p_coll = 'letter' then jsonb_build_object('open', p_data->'open')
      when p_coll = 'game' and p_data->>'next' = p.id::text and (p.seen_at is null or p.seen_at < now() - interval '1 minute') then '{}'::jsonb  -- not while both are playing
      when p_coll = 'wish' and fresh and p_data->>'kind' = 'shop' then jsonb_build_object('text', p_data->'text') end;
  elsif p.id is not null and p_coll = 'quiz' and old.id is null and private.wants(p.notify, pref) then
    msg := '{}';  -- the answers stay hidden, the news does not
  end if;
  if msg is not null then
    if p_coll = 'miss' then update public.members set miss_at = now() where id = m.id; end if;
    if p_coll in ('status', 'note', 'body', 'quiz', 'game') then  -- only the latest one matters
      delete from public.outbox where to_id = p.id and from_id = m.id and kind = k;
    end if;
    perform private.tell(p, m.id, p_coll, msg);
  end if;
  return extract(epoch from cur.updated_at) * 1000;
end $$;
create or replace function public.app_put(p_init text, p_coll text, p_id text, p_data jsonb) returns float8
language sql security definer set search_path = '' as $$ select private.put(private.me(p_init), p_coll, p_id, p_data) $$;

-- One tap: what someone needs right now. The partner answers with one tap too.
create or replace function private.need(m public.members, p_kind text, p_text text default '') returns void
language plpgsql set search_path = '' as $$
declare p public.members := private.partner(m); i text := 'n' || private.code();
begin
  if p.id is null then raise exception 'no_partner' using errcode = 'PT409'; end if;
  if (p_kind in ('sweet','hug','space','listen','gentle','pain','hungry','warm','call','here') or (p_kind = 'own' and length(trim(p_text)) between 1 and 200)) is not true then
    raise exception 'bad_data' using errcode = 'PT400';
  end if;
  perform private.lock_couple(m.couple);
  perform private.too_many((select count(*) >= 60 from public.docs where couple = m.couple and coll = 'need' and author = m.id and updated_at > now() - interval '1 day'));
  update public.docs set deleted = true, data = '{}' where couple = m.couple and coll = 'need' and not deleted
    and id not in (select id from public.docs where couple = m.couple and coll = 'need' and not deleted order by (data->>'ts')::float8 desc limit 99);
  insert into public.docs(couple, coll, id, author, data) values (m.couple, 'need', i, m.id,
    jsonb_build_object('k', p_kind, 'text', case when p_kind = 'own' then trim(p_text) else '' end, 'ts', extract(epoch from now()) * 1000));
  if private.wants(p.notify, 'need') then
    perform private.tell(p, m.id, 'need', jsonb_build_object('id', i, 'k', p_kind, 'text', case when p_kind = 'own' then trim(p_text) end));
  end if;
end $$;
create or replace function private.need_reply(m public.members, p_id text, p_re text) returns boolean
language plpgsql set search_path = '' as $$
declare p public.members := private.partner(m); d public.docs;
begin
  if p_re in ('ok','coming','buying','hugs','later') is not true then raise exception 'bad_data' using errcode = 'PT400'; end if;
  update public.docs set data = data || jsonb_build_object('re', p_re, 'at', extract(epoch from now()) * 1000)
    where couple = m.couple and coll = 'need' and id = p_id and author <> m.id and not deleted and data->>'re' is null returning * into d;
  if d.id is null then return false; end if;
  if private.wants(p.notify, 'need') then perform private.tell(p, m.id, 'needre', jsonb_build_object('k', d.data->'k', 'text', d.data->'text', 're', p_re)); end if;
  return true;
end $$;
create or replace function public.app_need(p_init text, p_kind text, p_text text default '') returns void
language sql security definer set search_path = '' as $$ select private.need(private.me(p_init), p_kind, p_text) $$;
create or replace function public.app_need_reply(p_init text, p_id text, p_re text) returns boolean
language sql security definer set search_path = '' as $$ select private.need_reply(private.me(p_init), p_id, p_re) $$;

-- The text of the partner's letter, once its day has come where the reader is.
create or replace function public.app_letter(p_init text, p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  return (select data->>'text' from public.docs where couple = m.couple and coll = 'letter' and id = p_id and not deleted
    and (author = m.id or data->>'open' <= private.local(m.tz)::date::text));
end $$;

-- The poll of the week: vote with p_choice, then see the totals.
create or replace function public.app_poll(p_init text, p_choice int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); w date := date_trunc('week', now() at time zone 'UTC')::date; mine int; total int;
begin
  if p_choice between 0 and 2 then insert into public.poll_votes values (w, m.id, p_choice) on conflict do nothing; end if;
  select choice into mine from public.poll_votes where week = w and member = m.id;
  select count(*) into total from public.poll_votes where week = w;
  return jsonb_build_object('q', (w - date '2000-01-03') / 7 % 6, 'mine', mine,
    'theirs', case when mine is not null then (select choice from public.poll_votes where week = w and member = (private.partner(m)).id) end,
    'counts', case when mine is not null and total >= 10 then (  -- fewer would point at somebody
      select jsonb_agg((select count(*) from public.poll_votes where week = w and choice = c) order by c) from generate_series(0, 2) c) end);
end $$;

-- Totals of a stretch of days that the app cannot count by itself.
create or replace function public.app_recap(p_init text, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); z text := coalesce(m.tz, 'UTC');
begin
  return jsonb_build_object(
    'messages', (select count(*) from public.messages where couple = m.couple and not deleted
      and created_at >= p_from::timestamp at time zone z and created_at < (p_to + 1)::timestamp at time zone z),
    'answers', (select count(*) from (select day from public.answers where couple = m.couple and day between p_from and p_to group by day having count(*) = 2) x));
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
  perform private.too_many((select count(*) >= 3000 or count(*) filter (where kind <> 'text') >= 150
    from public.messages where author = m.id and created_at > now() - interval '1 day'));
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
  delete from public.docs where couple = m.couple and (deleted or (coll in ('meta', 'streak') and id = 'couple') or coll in ('need', 'letter', 'quiz', 'game'));
  delete from public.messages where couple = m.couple;
  delete from public.answers where couple = m.couple;
  delete from public.questions_sent where couple = m.couple;
  delete from public.outbox where to_id in (m.id, p.id);
  -- Both get a new couple, so that both apps start from a clean copy.
  update public.docs set couple = case when author = m.id then a else b end where couple = m.couple;
  update public.members set spicy = 0, couple = case when id = m.id then a else b end where couple = m.couple;
end $$;

-- The 18+ cards: p_level 0 to 3 stores a choice. Cards come only once both have chosen, up to the lower level.
create or replace function public.app_spicy(p_init text, p_level int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members := private.partner(m); l int;
begin
  if p_level = 0 then update public.members set spicy = 0 where id = m.id; end if;  -- always possible
  if not private.spicy_on(m, p) then raise exception 'forbidden' using errcode = 'PT403'; end if;
  if p_level between 0 and 3 then update public.members set spicy = p_level where id = m.id returning * into m; end if;
  l := least(m.spicy, p.spicy);
  return jsonb_build_object('mine', m.spicy, 'level', l, 'cards', coalesce((select jsonb_agg(c.x order by c.i)
    from public.spicy_cards s cross join lateral jsonb_array_elements(s.levels) with ordinality c(x, i)
    where c.i <= l and s.lang = case when exists (select 1 from public.spicy_cards where lang = m.lang) then m.lang else 'en' end), '[]'));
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
  delete from public.poll_votes where member = m.id;
  delete from public.circles where owner = m.id;
  delete from public.posts where author = m.id;
  delete from public.circle_members where member = m.id;
  delete from public.hearts where member = m.id;
  delete from public.reports where member = m.id;
  delete from public.blocks where member = m.id or other = m.id;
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

create or replace function public.app_tz(p_init text, p_tz text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  if exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then update public.members set tz = p_tz where id = m.id; end if;
end $$;

create or replace function public.app_answer(p_init text, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  if length(trim(p_text)) between 1 and 2000 is not true then raise exception 'bad_data' using errcode = 'PT400'; end if;
  return private.give_answer(m, p_text);
end $$;

-- Earlier questions that both have answered, newest first.
create or replace function public.app_answers(p_init text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init); p public.members := private.partner(m);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'q', x.q, 'mine', x.mine, 'theirs', x.theirs) order by x.day desc), '[]') from (
    select s.day, s.q, a.text mine, b.text theirs from public.questions_sent s
      join public.answers a on a.couple = s.couple and a.day = s.day and a.member = m.id
      join public.answers b on b.couple = s.couple and b.day = s.day and b.member = p.id
    where s.couple = m.couple order by s.day desc limit 60) x);
end $$;

-- Everything this person entered. Pictures are the small versions: the full ones would not fit into one answer.
create or replace function public.app_export(p_init text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  return jsonb_build_object(
    'account', jsonb_build_object('email', m.email, 'name', m.name, 'telegram_id', m.tg_id, 'language', m.lang, 'time_zone', m.tz, 'created', m.created_at,
      'notifications', m.notify, 'circle_name', m.handle, 'cards_18', m.spicy),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('type', coll, 'id', id, 'updated', updated_at, 'data', data - 'img') order by coll, updated_at), '[]')
      from public.docs where couple = m.couple and author = m.id and not deleted and coll <> 'photo'),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('sent', created_at, 'type', kind, 'text', text) order by id), '[]')
      from public.messages where author = m.id and not deleted),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'text', text) order by day), '[]') from public.answers where member = m.id),
    'circle_posts', (select coalesce(jsonb_agg(jsonb_build_object('written', created_at, 'text', text) order by id), '[]') from public.posts where author = m.id));
end $$;

-- ───────────────────────── women's circles ────────────────────────
-- Open to people who say they are a woman or who track their own cycle. Members see made-up names only: no function returns
-- a member's id, and what somebody writes is never shown to the partner they are connected to.
create or replace function private.circle_me(p_init text, p_named boolean default true) returns public.members
language plpgsql set search_path = '' as $$
declare m public.members := private.me(p_init);
begin
  if m.banned then raise exception 'circle_banned' using errcode = 'PT403'; end if;
  if not exists (select 1 from public.app_config where key = 'community' and value = 'on') or not exists (
    select 1 from public.docs where couple = m.couple and not deleted
      and ((coll = 'meta' and id = 'u' || m.id and data->>'gender' = 'female') or (coll = 'cycle' and id = m.id::text))) then
    raise exception 'circle_closed' using errcode = 'PT403';
  end if;
  if p_named and m.handle is null then raise exception 'circle_name' using errcode = 'PT403'; end if;
  return m;
end $$;

create or replace function private.in_circle(p_circle bigint, m public.members) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.circles where id = p_circle and topic is not null)
      or exists (select 1 from public.circle_members where circle = p_circle and member = m.id) $$;

create or replace function private.sees(p public.posts, m public.members) returns boolean
language sql stable set search_path = '' as $$
  select p.author = m.id or (not p.hidden
    and not exists (select 1 from public.members where id = p.author and couple = m.couple)
    and not exists (select 1 from public.blocks where (member = m.id and other = p.author) or (member = p.author and other = m.id))) $$;

-- A post that this person can see, or an error.
create or replace function private.seen_post(p_post bigint, m public.members) returns public.posts
language plpgsql stable set search_path = '' as $$
declare x public.posts;
begin
  select * into x from public.posts where id = p_post;
  if x.id is null or not private.in_circle(x.circle, m) or not private.sees(x, m) then raise exception 'gone' using errcode = 'PT404'; end if;
  return x;
end $$;

create or replace function public.app_circles(p_init text, p_lang text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init, false);
begin
  if m.handle is null then return '{"me":null}'; end if;
  if p_lang !~ '^(en|fa|ar|tr|es|fr|de|ru|pt|hi|zh|ja|ko)$' then p_lang := 'en'; end if;
  insert into public.circles(topic, lang) select x, p_lang from unnest(array['pain','irregular','mood','pcos','products','care','love','ask']) x
    where not exists (select 1 from public.circles where topic = x and lang = p_lang) on conflict do nothing;
  return jsonb_build_object('me', jsonb_build_object('handle', m.handle, 'face', m.face, 'blocked', (select count(*) from public.blocks where member = m.id)),
    'rooms', (select jsonb_agg(jsonb_build_object('id', c.id, 'topic', c.topic, 'posts', (
        select count(*) from public.posts p where p.circle = c.id and p.parent is null and not p.hidden)) order by c.id) from public.circles c where c.lang = p_lang),
    'own', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'about', c.about, 'code', c.code, 'owner', c.owner = m.id,
        'members', (select count(*) from public.circle_members where circle = c.id)) order by c.id), '[]')
      from public.circles c join public.circle_members k on k.circle = c.id and k.member = m.id));
end $$;

create or replace function public.app_circle_name(p_init text, p_handle text, p_face text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init, false);
begin
  p_handle := regexp_replace(trim(p_handle), '\s+', ' ', 'g');
  if (length(p_handle) between 2 and 20 and p_handle !~ '[@/<>:.]' and p_handle ~ '[[:alpha:]]' and length(p_face) between 1 and 8) is not true then
    raise exception 'bad_name' using errcode = 'PT400';
  end if;
  update public.members set handle = p_handle, face = p_face where id = m.id;
exception when unique_violation then raise exception 'taken' using errcode = 'PT409';
end $$;

create or replace function public.app_circle_new(p_init text, p_name text, p_about text default '') returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); c bigint;
begin
  if (length(trim(p_name)) between 1 and 40 and length(coalesce(p_about, '')) <= 200) is not true then raise exception 'bad_data' using errcode = 'PT400'; end if;
  perform private.too_many((select count(*) >= 5 from public.circles where owner = m.id));
  insert into public.circles(name, about, owner, code) values (trim(p_name), trim(coalesce(p_about, '')), m.id, private.code()) returning id into c;
  insert into public.circle_members values (c, m.id);
  return c;
end $$;

create or replace function public.app_circle_join(p_init text, p_code text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); c public.circles;
begin
  select * into c from public.circles where code = upper(trim(p_code)) for update;
  if c.id is null then return null; end if;
  if not exists (select 1 from public.circle_members where circle = c.id and member = m.id) then
    if (select count(*) >= 50 from public.circle_members where circle = c.id) then raise exception 'circle_full' using errcode = 'PT409'; end if;
    insert into public.circle_members values (c.id, m.id);
  end if;
  return c.id;
end $$;

-- The owner closes the circle for everyone; anybody else just leaves.
create or replace function public.app_circle_leave(p_init text, p_circle bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init);
begin
  delete from public.circles where id = p_circle and owner = m.id;
  delete from public.circle_members where circle = p_circle and member = m.id;
end $$;

-- Posts of a circle, newest first, or the replies to p_parent, oldest first.
create or replace function public.app_posts(p_init text, p_circle bigint, p_parent bigint default null, p_before bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); owner boolean;
begin
  if not private.in_circle(p_circle, m) then raise exception 'gone' using errcode = 'PT404'; end if;
  if p_parent is not null and (private.seen_post(p_parent, m)).circle <> p_circle then raise exception 'gone' using errcode = 'PT404'; end if;
  owner := exists (select 1 from public.circles c where c.id = p_circle and c.owner = m.id);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'text', p.text, 'handle', a.handle, 'face', a.face, 'mine', p.author = m.id, 'hidden', p.hidden,
      'owner', owner, 'ts', extract(epoch from p.created_at) * 1000,
      'hearts', (select count(*) from public.hearts where post = p.id),
      'hearted', exists (select 1 from public.hearts where post = p.id and member = m.id),
      'replies', (select count(*) from public.posts r where r.parent = p.id and private.sees(r, m)))
      order by case when p_parent is null then -p.id else p.id end), '[]')
    from (select * from public.posts x where x.circle = p_circle and x.parent is not distinct from p_parent and private.sees(x, m)
        and (p_before is null or x.id < p_before)
      order by x.id desc limit case when p_parent is null then 20 else 200 end) p
    join public.members a on a.id = p.author);
end $$;

create or replace function public.app_post(p_init text, p_circle bigint, p_text text, p_parent bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); up public.posts; a public.members; r bigint;
        plain text := translate(p_text, '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789');
begin
  if (length(trim(p_text)) between 1 and 2000) is not true then raise exception 'bad_data' using errcode = 'PT400'; end if;
  if not private.in_circle(p_circle, m) then raise exception 'gone' using errcode = 'PT404'; end if;
  if plain ~* '(https?:|www\.|t\.me|[a-z0-9-]+\.(com|net|org|ir|me|io|co|ru|de|app|info|link|shop|xyz)([^a-z]|$)|@[a-z0-9_.]{3,}|[0-9]([ ().-]*[0-9]){8,})' then
    raise exception 'no_contact' using errcode = 'PT400';
  end if;
  if p_parent is not null then
    up := private.seen_post(p_parent, m);
    if up.circle <> p_circle or up.parent is not null then raise exception 'gone' using errcode = 'PT404'; end if;
  end if;
  perform private.too_many((select count(*) filter (where parent is null) >= 10 and p_parent is null or count(*) >= 80
    from public.posts where author = m.id and created_at > now() - interval '1 day'));
  insert into public.posts(circle, parent, author, text) values (p_circle, p_parent, m.id, trim(p_text)) returning id into r;
  if up.author <> m.id then
    select * into a from public.members where id = up.author;
    delete from public.outbox where to_id = a.id and kind = 'reply';  -- one notice is enough
    if private.wants(a.notify, 'circle') then perform private.tell(a, a.id, 'reply', '{}'); end if;  -- says nothing about the circle: screens get seen
  end if;
  return r;
end $$;

create or replace function public.app_heart(p_init text, p_post bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); x public.posts := private.seen_post(p_post, m);
begin
  delete from public.hearts where post = x.id and member = m.id;
  if found then return false; end if;
  insert into public.hearts values (x.id, m.id);
  return true;
end $$;

create or replace function public.app_report(p_init text, p_post bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); x public.posts := private.seen_post(p_post, m);
begin
  if p_reason !~ '^[a-z]{1,20}$' or x.author = m.id then raise exception 'bad_data' using errcode = 'PT400'; end if;
  perform private.too_many((select count(*) >= 20 from public.reports where member = m.id and created_at > now() - interval '1 day'));
  insert into public.reports(post, member, reason) values (x.id, m.id, p_reason) on conflict do nothing;
  update public.posts set hidden = true where id = x.id and not reviewed and (select count(*) from public.reports where post = x.id) >= 3;
end $$;

-- Neither of the two sees the other again. p_kick: the owner also takes them out of the circle and changes its code.
create or replace function public.app_block(p_init text, p_post bigint, p_kick boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init); x public.posts := private.seen_post(p_post, m);
begin
  if x.author = m.id then raise exception 'bad_data' using errcode = 'PT400'; end if;
  if p_kick then
    update public.circles set code = private.code() where id = x.circle and owner = m.id;
    if not found then raise exception 'forbidden' using errcode = 'PT403'; end if;
    delete from public.circle_members where circle = x.circle and member = x.author;
    delete from public.posts where circle = x.circle and author = x.author;
  else
    insert into public.blocks values (m.id, x.author) on conflict do nothing;
  end if;
end $$;
create or replace function public.app_unblock(p_init text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init);
begin delete from public.blocks where member = m.id; end $$;

create or replace function public.app_post_delete(p_init text, p_post bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.members := private.circle_me(p_init);
begin
  delete from public.posts p where p.id = p_post and (p.author = m.id or exists (select 1 from public.circles where id = p.circle and owner = m.id));
end $$;

-- ───────────────────────────── bot API ────────────────────────────
-- p_community: somebody receives the reports. Without a moderator the circles stay closed.
drop function if exists public.bot_setup(text, text);
create or replace function public.bot_setup(p_secret text, p_username text, p_community boolean default false)
returns void language sql security definer set search_path = '' as $$
  insert into public.app_config(key, value) values ('webapp_secret', p_secret), ('bot_username', p_username),
    ('community', case when p_community then 'on' else 'off' end)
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

drop function if exists public.bot_question(date, int);
drop function if exists public.bot_answer(bigint, text, date);
drop function if exists public.bot_reminders(date);

-- Announces today's question, once per couple, when it is p_hour o'clock where they are. Returns who has not answered yet.
create or replace function public.bot_question(p_hour int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text; q public.questions_sent; r jsonb := '[]';
begin
  for c in select couple from (select couple, (array_agg(tz order by id))[1] tz from public.members group by couple having count(*) = 2) x
      where extract(hour from private.local(tz)) >= p_hour and not exists (
        select 1 from public.questions_sent s where s.couple = x.couple and s.day = private.local(x.tz)::date and s.asked)
      limit 200
  loop
    q := private.question(c);
    update public.questions_sent set asked = true where couple = c and day = q.day;
    r := r || (select coalesce(jsonb_agg(jsonb_build_object('tg_id', m.tg_id, 'lang', m.lang, 'q', q.q, 'subs', private.subs(m.id)) order by m.id), '[]')
      from public.members m where m.couple = c and private.wants(m.notify, 'question')
        and not exists (select 1 from public.answers a where a.couple = c and a.day = q.day and a.member = m.id));
  end loop;
  return r;
end $$;

-- Daily pill reminders that are due at the person's own time.
create or replace function public.bot_pills() returns jsonb
language sql security definer set search_path = '' as $$
  with due as (
    update public.members m set pilled = private.local(m.tz)::date from public.docs d
    where d.couple = m.couple and d.coll = 'priv' and d.id = m.id::text and not d.deleted and d.data->'pill'->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and m.pilled is distinct from private.local(m.tz)::date and d.data->'pill'->>'taken' is distinct from private.local(m.tz)::date::text
      and private.local(m.tz)::time between (d.data->'pill'->>'time')::time and (d.data->'pill'->>'time')::time + least(interval '1 hour', '23:59:59'::time - (d.data->'pill'->>'time')::time)
    returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('tg_id', tg_id, 'lang', lang, 'subs', private.subs(id))), '[]') from due where coalesce(notify->>'all', 'true') <> 'false' $$;

-- What the buttons in Telegram do. status: done | none (no account) | partner (not connected) | gone | limit
create or replace function public.bot_act(p_tg bigint, p_kind text, p_a text default '', p_b text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members; d jsonb; day text; st text := 'done'; ms float8 := extract(epoch from now()) * 1000;
begin
  select * into m from public.members where tg_id = p_tg;
  if not found then return '{"status":"none"}'; end if;
  day := private.local(m.tz)::date;
  if p_kind in ('miss', 'need', 're') and (private.partner(m)).id is null then st := 'partner';
  elsif p_kind = 'mood' then
    perform private.put(m, 'status', m.id::text, jsonb_build_object('emoji', left(p_a, 16), 'label', left(p_b, 24), 'act', '', 'day', day, 'ts', ms));
  elsif p_kind = 'miss' then
    select data into d from public.docs where couple = m.couple and coll = 'miss' and id = m.id::text and not deleted;
    perform private.put(m, 'miss', m.id::text, jsonb_build_object('count', case when d->>'day' = day then (d->>'count')::int else 0 end + 1, 'day', day, 'ts', ms));
  elsif p_kind = 'need' then perform private.need(m, p_a);
  elsif p_kind = 're' then if not private.need_reply(m, p_a, p_b) then st := 'gone'; end if;
  elsif p_kind = 'pill' then
    update public.docs set data = jsonb_set(data, '{pill,taken}', to_jsonb(day)) where couple = m.couple and coll = 'priv' and id = m.id::text and not deleted and data ? 'pill';
  else st := 'gone'; end if;
  return jsonb_build_object('status', st, 'lang', m.lang);
exception when sqlstate 'PT429' then return jsonb_build_object('status', 'limit', 'lang', m.lang);
end $$;

create or replace function public.bot_answer(p_tg bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.members;
begin
  select * into m from public.members where tg_id = p_tg;
  if not found then return '{"status":"none"}'; end if;
  return private.give_answer(m, p_text) || jsonb_build_object('lang', m.lang);
end $$;

-- The reminders of everyone for whom a new day has reached p_hour. Each person's day is handed out once; null: nobody is due.
create or replace function public.bot_reminders(p_hour int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare who bigint[];
begin
  with due as (
    update public.members set reminded = private.local(tz)::date where id in (
      select id from public.members where extract(hour from private.local(tz)) >= p_hour and reminded is distinct from private.local(tz)::date limit 200)
    returning id)
  select array_agg(id) into who from due;
  if who is null then return null; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('coll', d.coll, 'id', d.id, 'data', d.data - 'text', 'tg_id', m.tg_id, 'lang', m.lang, 'day', m.reminded,
      'subs', private.subs(m.id), 'own', d.coll = 'cycle' and d.id = m.id::text,
      'owner', case when d.coll = 'cycle' then private.dname(d.author) when d.id = 'bday_' || d.author or d.coll = 'letter' then private.dname(d.author) end)), '[]')
    from public.docs d join public.members m using (couple)
    where m.id = any(who) and not d.deleted and (m.tg_id is not null or exists (select 1 from public.push_subs where member = m.id)) and not private.hidden(d, m.id)
      and ((d.coll = 'events' and private.wants(m.notify, 'reminder'))
        or (d.coll = 'cycle' and private.wants(m.notify, 'cycle') and (d.id = m.id::text or m.notify->>'morning' is distinct from 'true'))
        or (d.coll = 'letter' and d.author <> m.id and d.data->>'open' = m.reminded::text and private.wants(m.notify, 'duo')))) || (
    -- once a month the recap, and for those who asked for it the partner's day in one message
    select coalesce(jsonb_agg(jsonb_build_object('coll', x.kind, 'id', '', 'tg_id', m.tg_id, 'lang', m.lang, 'day', m.reminded, 'subs', private.subs(m.id), 'own', false,
      'owner', private.dname(p.id), 'data', case when x.kind = 'month' then '{}' else jsonb_strip_nulls(jsonb_build_object(
        'cycle', (select d.data from public.docs d where d.couple = m.couple and d.coll = 'cycle' and d.id = p.id::text and not d.deleted and not private.hidden(d, m.id)),
        'mood', (select d.data - 'days' - 'hist' from public.docs d where d.couple = m.couple and d.coll = 'status' and d.id = p.id::text and not d.deleted and not private.hidden(d, m.id) and d.updated_at > now() - interval '18 hours'),
        'sym', (select d.data->'sym' from public.docs d where d.couple = m.couple and d.coll = 'body' and d.id = p.id::text and not d.deleted and not private.hidden(d, m.id) and d.updated_at > now() - interval '18 hours'))) end)), '[]')
    from public.members m join public.members p on p.couple = m.couple and p.id <> m.id cross join (values ('month'), ('morning')) x(kind)
    where m.id = any(who) and case x.kind when 'month' then extract(day from m.reminded) = 1 and private.wants(m.notify, 'duo')
      else m.notify->>'morning' = 'true' and private.wants(m.notify, 'morning') end);
end $$;

-- The owner's switch of the 18+ cards. Every argument is optional; returns the state.
create or replace function public.bot_spicy(p_on boolean default null, p_block text default null, p_cards jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_cards is not null then
    insert into public.spicy_cards(lang, levels) select key, value from jsonb_each(p_cards) on conflict (lang) do update set levels = excluded.levels;
  end if;
  insert into public.app_config(key, value) values ('spicy', 'off'),
    ('spicy_block', 'AE AF BD BH BN CN DZ EG ID IQ IR JO KP KW LB LY MR MV MY OM PK PS QA SA SD SO SY YE') on conflict (key) do nothing;
  update public.app_config set value = case when p_on then 'on' else 'off' end where key = 'spicy' and p_on is not null;
  update public.app_config set value = p_block where key = 'spicy_block' and p_block is not null;
  return jsonb_build_object('on', (select value = 'on' from public.app_config where key = 'spicy'),
    'block', (select value from public.app_config where key = 'spicy_block'), 'cards', (select count(*) from public.spicy_cards));
end $$;

-- Reported posts for the moderator, each new report once.
create or replace function public.bot_reports() returns jsonb
language sql security definer set search_path = '' as $$
  with fresh as (update public.reports set told = true where not told returning post)
  select coalesce(jsonb_agg(jsonb_build_object('post', p.id, 'text', p.text, 'handle', a.handle, 'hidden', p.hidden,
      'reasons', (select string_agg(reason, ', ') from public.reports where post = p.id))), '[]')
  from public.posts p join public.members a on a.id = p.author where p.id in (select post from fresh) and not p.reviewed $$;

-- p_action: keep | remove | ban
create or replace function public.bot_moderate(p_post bigint, p_action text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare a bigint;
begin
  select author into a from public.posts where id = p_post;
  if a is null then return false; end if;
  if p_action = 'keep' then update public.posts set hidden = false, reviewed = true where id = p_post;
  elsif p_action = 'remove' then delete from public.posts where id = p_post;
  elsif p_action = 'ban' then
    update public.members set banned = true where id = a;
    delete from public.circles where owner = a;
    delete from public.posts where author = a;
    delete from public.circle_members where member = a;
  else return false; end if;
  return true;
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
