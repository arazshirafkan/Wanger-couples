-- Standalone web authentication and browser-managed couple invitations.
-- Telegram identity remains optional so the legacy Mini App adapter can coexist.
alter table public.profiles alter column tg_id drop not null;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  safe_name text;
begin
  safe_name := left(
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Partner'
    ),
    60
  );

  insert into public.profiles(id, tg_id, display_name, tz, locale)
  values(new.id, null, safe_name, 'UTC', 'fa')
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;
drop trigger if exists wanger_auth_user_profile_bootstrap on auth.users;
create trigger wanger_auth_user_profile_bootstrap
after insert on auth.users
for each row execute function private.handle_new_auth_user();

create or replace function private.create_my_invitation(
  p_token_hash text,
  p_ttl_seconds integer default 172800
)
returns table(invitation_id uuid, couple_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target_couple uuid;
  active_count integer;
  new_invitation uuid;
  expiry timestamptz;
begin
  if caller is null then raise exception 'authentication_required'; end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid_invitation_hash'; end if;
  if p_ttl_seconds < 3600 or p_ttl_seconds > 604800 then raise exception 'invalid_invitation_ttl'; end if;
  if not exists(select 1 from public.profiles p where p.id = caller) then
    raise exception 'profile_missing';
  end if;

  -- Serialize first-time couple creation for this user.
  perform pg_advisory_xact_lock(hashtextextended(caller::text, 0));

  select cm.couple_id into target_couple
  from public.couple_members cm
  where cm.user_id = caller and cm.left_at is null
  limit 1;

  if target_couple is null then
    insert into public.couples default values returning id into target_couple;
    insert into public.couple_members(couple_id, user_id)
    values(target_couple, caller);
  end if;

  perform 1 from public.couples c where c.id = target_couple for update;

  select count(*) into active_count
  from public.couple_members cm
  where cm.couple_id = target_couple and cm.left_at is null;

  if active_count >= 2 then raise exception 'couple_full'; end if;
  if not exists(
    select 1 from public.couple_members cm
    where cm.couple_id = target_couple and cm.user_id = caller and cm.left_at is null
  ) then raise exception 'not_member'; end if;

  update public.invitations i
  set revoked_at = now()
  where i.couple_id = target_couple
    and i.used_at is null
    and i.revoked_at is null;

  expiry := now() + make_interval(secs => p_ttl_seconds);
  insert into public.invitations(couple_id, created_by, token_hash, expires_at)
  values(target_couple, caller, p_token_hash, expiry)
  returning id into new_invitation;

  return query select new_invitation, target_couple, expiry;
end;
$$;

create or replace function private.accept_couple_invitation(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  invitation public.invitations;
  active_count integer;
begin
  if caller is null then raise exception 'authentication_required'; end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid_invitation'; end if;
  if not exists(select 1 from public.profiles p where p.id = caller) then
    raise exception 'profile_missing';
  end if;

  select i.* into invitation
  from public.invitations i
  where i.token_hash = p_token_hash
  for update;

  if not found then
    raise exception 'invalid_invitation';
  end if;
  if invitation.used_at is not null
    or invitation.revoked_at is not null
    or invitation.expires_at <= now()
    or invitation.created_by = caller
  then
    raise exception 'invalid_invitation';
  end if;

  perform 1 from public.couples c where c.id = invitation.couple_id for update;

  if exists(
    select 1 from public.couple_members cm
    where cm.user_id = caller and cm.left_at is null
  ) then
    raise exception 'already_in_couple';
  end if;

  select count(*) into active_count
  from public.couple_members cm
  where cm.couple_id = invitation.couple_id and cm.left_at is null;

  if active_count >= 2 then raise exception 'couple_full'; end if;

  insert into public.couple_members(couple_id, user_id)
  values(invitation.couple_id, caller)
  on conflict(couple_id, user_id)
  do update set joined_at = now(), left_at = null;

  update public.invitations
  set used_by = caller, used_at = now()
  where id = invitation.id;

  return invitation.couple_id;
end;
$$;

-- Keep privileged implementations in the non-exposed private schema.
revoke all on function private.create_my_invitation(text, integer) from public, anon, authenticated;
revoke all on function private.accept_couple_invitation(text) from public, anon, authenticated;
grant execute on function private.create_my_invitation(text, integer) to authenticated;
grant execute on function private.accept_couple_invitation(text) to authenticated;

-- Exposed PostgREST RPCs are SECURITY INVOKER wrappers only.
create or replace function public.create_my_invitation(
  p_token_hash text,
  p_ttl_seconds integer default 172800
)
returns table(invitation_id uuid, couple_id uuid, expires_at timestamptz)
language sql
security invoker
set search_path = ''
as $wrapper$
  select * from private.create_my_invitation(p_token_hash, p_ttl_seconds);
$wrapper$;

create or replace function public.accept_couple_invitation(p_token_hash text)
returns uuid
language sql
security invoker
set search_path = ''
as $wrapper$
  select private.accept_couple_invitation(p_token_hash);
$wrapper$;

revoke all on function public.create_my_invitation(text, integer) from public, anon, authenticated;
revoke all on function public.accept_couple_invitation(text) from public, anon, authenticated;
grant execute on function public.create_my_invitation(text, integer) to authenticated;
grant execute on function public.accept_couple_invitation(text) to authenticated;
