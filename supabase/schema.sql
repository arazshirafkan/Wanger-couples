-- Run once in Supabase: SQL Editor -> New query -> Run
create table docs(
  couple text not null, coll text not null, id text not null,
  data jsonb not null default '{}', updated_at timestamptz not null default now(),
  primary key(couple, coll, id));
create function touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger docs_touch before update on docs for each row execute function touch();

create table members(tg_id bigint primary key, couple text not null, name text);
create table questions_sent(couple text, day date, q text, primary key(couple, day));
create table answers(couple text, day date, tg_id bigint, text text, primary key(couple, day, tg_id));

alter table docs enable row level security;
alter table members enable row level security;
alter table questions_sent enable row level security;
alter table answers enable row level security;
-- The app sends the couple's secret code in the x-couple header; only that couple's rows are visible.
create policy couple_only on docs for all
  using (couple = coalesce(current_setting('request.headers', true)::json->>'x-couple', ''))
  with check (couple = coalesce(current_setting('request.headers', true)::json->>'x-couple', ''));
-- members / questions_sent / answers have no policies: only the bot (service key) can use them.
