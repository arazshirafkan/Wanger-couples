-- Focused tests for the standalone email-auth bootstrap and web invitation RPCs.
do $$
declare
  owner_id uuid := gen_random_uuid();
  partner_id uuid := gen_random_uuid();
  invite_hash text := md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text);
  invite_row record;
  active_members integer;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (owner_id, 'web-owner-' || owner_id::text || '@example.invalid', '{"display_name":"Web Owner"}'::jsonb),
    (partner_id, 'web-partner-' || partner_id::text || '@example.invalid', '{"display_name":"Web Partner"}'::jsonb);

  if not exists (
    select 1 from public.profiles p
    where p.id = owner_id and p.tg_id is null and p.display_name = 'Web Owner'
  ) then
    raise exception 'web_auth_profile_bootstrap_failed';
  end if;

  if has_function_privilege('anon', 'public.create_my_invitation(text,integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.accept_couple_invitation(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.create_my_invitation(text,integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.accept_couple_invitation(text)', 'EXECUTE') then
    raise exception 'web_invitation_rpc_grants_invalid';
  end if;

  if has_schema_privilege('anon', 'private', 'USAGE')
     or not has_schema_privilege('authenticated', 'private', 'USAGE')
     or (select prosecdef from pg_proc where oid = 'public.create_my_invitation(text,integer)'::regprocedure)
     or (select prosecdef from pg_proc where oid = 'public.accept_couple_invitation(text)'::regprocedure)
     or not (select prosecdef from pg_proc where oid = 'private.create_my_invitation(text,integer)'::regprocedure)
     or not (select prosecdef from pg_proc where oid = 'private.accept_couple_invitation(text)'::regprocedure) then
    raise exception 'web_invitation_privilege_boundary_invalid';
  end if;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  select * into invite_row
  from public.create_my_invitation(invite_hash, 172800);

  if invite_row.invitation_id is null or invite_row.couple_id is null
     or invite_row.expires_at <= now() then
    raise exception 'web_invitation_creation_failed';
  end if;

  if not exists (
    select 1 from public.invitations i
    where i.id = invite_row.invitation_id
      and i.token_hash = invite_hash
      and i.used_at is null
      and i.revoked_at is null
  ) then
    raise exception 'web_invitation_hash_not_persisted';
  end if;

  perform set_config('request.jwt.claim.sub', partner_id::text, true);
  if public.accept_couple_invitation(invite_hash) <> invite_row.couple_id then
    raise exception 'web_invitation_acceptance_failed';
  end if;

  select count(*) into active_members
  from public.couple_members cm
  where cm.couple_id = invite_row.couple_id and cm.left_at is null;
  if active_members <> 2 then raise exception 'web_invitation_member_limit_failed'; end if;

  begin
    perform public.accept_couple_invitation(invite_hash);
    raise exception 'web_invitation_replay_was_accepted';
  exception
    when others then
      if sqlerrm = 'web_invitation_replay_was_accepted' then raise; end if;
      if sqlerrm <> 'invalid_invitation' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  begin
    perform public.accept_couple_invitation(repeat('b', 64));
    raise exception 'web_invalid_invitation_was_accepted';
  exception
    when others then
      if sqlerrm = 'web_invalid_invitation_was_accepted' then raise; end if;
      if sqlerrm <> 'invalid_invitation' then raise; end if;
  end;
end;
$$;
