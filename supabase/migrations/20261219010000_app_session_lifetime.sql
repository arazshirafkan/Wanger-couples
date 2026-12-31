-- Enforce a Wanger application session lifetime independently of Supabase plan features.
-- A session is created on its first non-refresh token issuance and may refresh for 12 hours.
-- Existing sessions without a registry row are rejected on refresh and must sign in again.

create table public.app_auth_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  started_at timestamptz not null default now()
);
alter table public.app_auth_sessions enable row level security;
revoke all on public.app_auth_sessions from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant select, insert on public.app_auth_sessions to supabase_auth_admin;
create policy app_auth_sessions_auth_admin_select on public.app_auth_sessions
  for select to supabase_auth_admin using (true);
create policy app_auth_sessions_auth_admin_insert on public.app_auth_sessions
  for insert to supabase_auth_admin with check (true);

create function public.app_session_token_hook(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_session_id uuid;
  v_method text;
  v_stored_user_id uuid;
  v_started_at timestamptz;
begin
  v_user_id := nullif(event->>'user_id', '')::uuid;
  v_session_id := nullif(event->'claims'->>'session_id', '')::uuid;
  v_method := event->>'authentication_method';

  if v_user_id is null or v_session_id is null or v_method is null then
    raise exception 'invalid_auth_session_context';
  end if;

  if v_method = 'token_refresh' then
    select s.user_id, s.started_at
      into v_stored_user_id, v_started_at
      from public.app_auth_sessions s
      where s.session_id = v_session_id;
    if not found then
      raise exception 'session_reauthentication_required';
    end if;
  else
    insert into public.app_auth_sessions(session_id, user_id)
      values (v_session_id, v_user_id)
      on conflict (session_id) do nothing;
    select s.user_id, s.started_at
      into v_stored_user_id, v_started_at
      from public.app_auth_sessions s
      where s.session_id = v_session_id;
  end if;

  if v_stored_user_id is distinct from v_user_id then
    raise exception 'session_identity_mismatch';
  end if;
  if v_started_at <= now() - interval '12 hours' then
    raise exception 'session_expired';
  end if;

  return event;
end;
$$;

revoke all on function public.app_session_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.app_session_token_hook(jsonb) to supabase_auth_admin;
