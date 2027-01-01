-- Phase 2: privacy controls, relationship lifecycle, portability and profile photos.
-- Apply after the Phase 1 migration. All tests use synthetic users only.

-- Append-only history of the current user's sharing decisions.
create table public.sharing_consent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  scope text not null check (scope in ('mood','cycle_phase','notification_details')),
  granted boolean not null,
  occurred_at timestamptz not null default now()
);
create index sharing_consent_events_owner_time
  on public.sharing_consent_events(user_id, occurred_at desc);
alter table public.sharing_consent_events enable row level security;
create policy consent_events_owner_read on public.sharing_consent_events
  for select using (user_id=(select auth.uid()));
revoke all on public.sharing_consent_events from anon, authenticated;
grant select on public.sharing_consent_events to authenticated;
revoke all on public.sharing_consent_events from anon;

-- Consent changes are recorded only when the effective state changes.
create or replace function public.set_consent(p_couple uuid, p_scope text, p_granted boolean)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare changed integer;
begin
  if p_scope not in ('mood','cycle_phase','notification_details') then
    raise exception 'invalid_consent_scope';
  end if;
  if not public.is_active_member(p_couple) then
    raise exception 'not_member';
  end if;

  if p_granted then
    insert into public.sharing_consents(user_id,couple_id,scope,granted,granted_at,revoked_at)
    values((select auth.uid()),p_couple,p_scope,true,now(),null)
    on conflict(user_id,couple_id,scope) do update set
      granted=true,granted_at=now(),revoked_at=null
    where public.sharing_consents.granted is distinct from true;
    get diagnostics changed=row_count;
  else
    update public.sharing_consents
       set granted=false,revoked_at=now()
     where user_id=(select auth.uid()) and couple_id=p_couple
       and scope=p_scope and granted=true;
    get diagnostics changed=row_count;
  end if;

  if changed>0 then
    insert into public.sharing_consent_events(user_id,couple_id,scope,granted)
    values((select auth.uid()),p_couple,p_scope,p_granted);
  end if;
end
$$;
revoke all on function public.set_consent(uuid,text,boolean) from public, anon;
grant execute on function public.set_consent(uuid,text,boolean) to authenticated;

-- When a relationship ends, record every revocation, including the partner's.
create or replace function public.leave_couple(p_user uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare c uuid;
begin
  select couple_id into c from public.couple_members
    where user_id=p_user and left_at is null;
  if c is null then return; end if;
  perform 1 from public.couples where id=c for update;
  if not exists(select 1 from public.couple_members
      where couple_id=c and user_id=p_user and left_at is null) then
    return;
  end if;

  update public.couple_members set left_at=now()
    where couple_id=c and user_id=p_user and left_at is null;

  with revoked as (
    update public.sharing_consents
       set granted=false, revoked_at=now()
     where couple_id=c and granted
     returning user_id,couple_id,scope
  )
  insert into public.sharing_consent_events(user_id,couple_id,scope,granted)
    select user_id,couple_id,scope,false from revoked;

  update public.invitations set revoked_at=now()
    where couple_id=c and used_at is null and revoked_at is null;
end
$$;

-- Authenticated users can leave only their own active relationship.
create or replace function public.leave_my_couple()
returns void
language plpgsql
security definer
set search_path=''
as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  perform public.leave_couple((select auth.uid()));
end
$$;
revoke all on function public.leave_my_couple() from public, anon;
grant execute on function public.leave_my_couple() to authenticated;

-- Preserve each join/leave transition even if the same couple is later rejoined.
create table public.relationship_membership_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  event text not null check (event in ('joined','left')),
  occurred_at timestamptz not null default now()
);
create index relationship_membership_events_owner_time
  on public.relationship_membership_events(user_id, occurred_at desc);
alter table public.relationship_membership_events enable row level security;
create policy relationship_events_owner_read on public.relationship_membership_events
  for select using (user_id=(select auth.uid()));
revoke all on public.relationship_membership_events from anon, authenticated;
grant select on public.relationship_membership_events to authenticated;

create or replace function public.log_relationship_membership_event()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if tg_op='INSERT' then
    insert into public.relationship_membership_events(user_id,couple_id,event,occurred_at)
    values(new.user_id,new.couple_id,'joined',new.joined_at);
  elsif old.left_at is null and new.left_at is not null then
    insert into public.relationship_membership_events(user_id,couple_id,event)
    values(new.user_id,new.couple_id,'left');
  elsif old.left_at is not null and new.left_at is null then
    insert into public.relationship_membership_events(user_id,couple_id,event,occurred_at)
    values(new.user_id,new.couple_id,'joined',new.joined_at);
  end if;
  return new;
end
$$;
create trigger relationship_membership_event_log
after insert or update of left_at on public.couple_members
for each row execute function public.log_relationship_membership_event();
revoke all on function public.log_relationship_membership_event() from public, anon, authenticated;

-- Backfill the currently represented membership state for pre-Phase-2 users.
insert into public.relationship_membership_events(user_id,couple_id,event,occurred_at)
select user_id,couple_id,'joined',joined_at from public.couple_members
union all
select user_id,couple_id,'left',left_at from public.couple_members where left_at is not null;

-- Safe historical views used by data export; raw invitation token hashes stay private.
create or replace function public.get_my_invitation_history()
returns jsonb
language sql
stable
security definer
set search_path=''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'couple_id',i.couple_id,'expires_at',i.expires_at,
    'used_at',i.used_at,'revoked_at',i.revoked_at
  ) order by i.expires_at desc),'[]'::jsonb)
  from public.invitations i
  where i.created_by=(select auth.uid())
$$;
revoke all on function public.get_my_invitation_history() from public, anon;
grant execute on function public.get_my_invitation_history() to authenticated;

create or replace function public.get_my_relationship_history()
returns jsonb
language sql
stable
security definer
set search_path=''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'couple_id',h.couple_id,
    'event',h.event,
    'relationship_start_date',c.relationship_start_date,
    'occurred_at',h.occurred_at
  ) order by h.occurred_at),'[]'::jsonb)
  from public.relationship_membership_events h
  join public.couples c on c.id=h.couple_id
  where h.user_id=(select auth.uid())
$$;
revoke all on function public.get_my_relationship_history() from public, anon;
grant execute on function public.get_my_relationship_history() to authenticated;

-- A safe lifecycle summary. Invitation token hashes are never returned.
create or replace function public.get_my_couple_lifecycle()
returns jsonb
language sql
stable
security definer
set search_path=''
as $$
  select jsonb_build_object(
    'couple_id',m.couple_id,
    'joined_at',m.joined_at,
    'active_member_count',(
      select count(*) from public.couple_members x
      where x.couple_id=m.couple_id and x.left_at is null
    ),
    'pending_invitations',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',i.id,'expires_at',i.expires_at,'created_by',i.created_by
      ) order by i.expires_at)
      from public.invitations i
      where i.couple_id=m.couple_id
        and i.created_by=(select auth.uid())
        and i.used_at is null and i.revoked_at is null
        and i.expires_at>now()
    ),'[]'::jsonb)
  )
  from public.couple_members m
  where m.user_id=(select auth.uid()) and m.left_at is null
  limit 1
$$;
revoke all on function public.get_my_couple_lifecycle() from public, anon;
grant execute on function public.get_my_couple_lifecycle() to authenticated;

create or replace function public.revoke_my_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare changed integer;
begin
  update public.invitations i
     set revoked_at=now()
   where i.id=p_invitation
     and i.created_by=(select auth.uid())
     and i.used_at is null and i.revoked_at is null
     and i.expires_at>now()
     and public.is_active_member(i.couple_id);
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'invitation_not_revokeable'; end if;
end
$$;
revoke all on function public.revoke_my_invitation(uuid) from public, anon;
grant execute on function public.revoke_my_invitation(uuid) to authenticated;

-- Export only information the signed-in user is entitled to access.
-- No service-role bypass and no invitation token hashes.
create or replace function public.export_my_data()
returns jsonb
language sql
stable
security invoker
set search_path=''
as $$
  select jsonb_build_object(
    'schema_version',2,
    'exported_at',now(),
    'profile',(select to_jsonb(p) from public.profiles p where p.id=(select auth.uid())),
    'memberships',(select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb)
      from public.couple_members m where m.user_id=(select auth.uid())),
    'relationship_history',(select public.get_my_relationship_history()),
    'couple_lifecycle',(select public.get_my_couple_lifecycle()),
    'invitation_history',(select public.get_my_invitation_history()),
    'consents',(select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb)
      from public.sharing_consents c where c.user_id=(select auth.uid())),
    'consent_history',(select coalesce(jsonb_agg(to_jsonb(h)),'[]'::jsonb)
      from public.sharing_consent_events h where h.user_id=(select auth.uid())),
    'diary',(select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb)
      from public.diary_entries d),
    'events',(select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb)
      from public.events e),
    'moods',(select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb)
      from public.mood_updates m where m.user_id=(select auth.uid())),
    'cycle_records',(select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb)
      from public.cycle_records c where c.user_id=(select auth.uid())),
    'question_log',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb)
      from public.question_log q),
    'answers',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb)
      from public.answers a where a.user_id=(select auth.uid()))
  )
$$;

-- A member who has left can still export events they personally created.
drop policy e_sel on public.events;
create policy e_sel on public.events for select using (
  created_by=(select auth.uid()) or public.is_active_member(couple_id)
);

-- The partner may see a profile photo only while the couple is active.
create or replace function public.get_couple_context_v2()
returns table(
  couple_id uuid,
  relationship_start_date date,
  partner_id uuid,
  partner_display_name text,
  partner_nickname text,
  partner_photo_path text
)
language sql
stable
security definer
set search_path=''
as $$
  select c.id,c.relationship_start_date,partner.user_id,
         p.display_name,p.nickname,p.photo_path
  from public.couple_members own
  join public.couples c on c.id=own.couple_id
  left join public.couple_members partner
    on partner.couple_id=own.couple_id
   and partner.left_at is null
   and partner.user_id<>(select auth.uid())
  left join public.profiles p on p.id=partner.user_id
  where own.user_id=(select auth.uid()) and own.left_at is null
  limit 1
$$;
revoke all on function public.get_couple_context_v2() from public, anon;
grant execute on function public.get_couple_context_v2() to authenticated;

-- Account deletion also removes authentication metadata not protected by an FK.
create or replace function public.purge_private()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  delete from public.diary_entries
    where author_id=old.id and visibility='private';
  delete from public.app_auth_sessions where user_id=old.id;
  delete from public.telegram_auth_nonces where tg_id=old.tg_id;
  delete from public.telegram_auth_rate_limits where tg_id=old.tg_id;
  return old;
end
$$;

create index if not exists app_auth_sessions_user_id_idx
  on public.app_auth_sessions(user_id);

-- Scheduled operational-data cleanup. It deliberately excludes relationship content.
create or replace function public.purge_expired_operational_data()
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare nonce_count integer; rate_count integer; session_count integer; outbox_count integer;
begin
  delete from public.telegram_auth_nonces
    where created_at < now()-interval '24 hours';
  get diagnostics nonce_count=row_count;

  delete from public.telegram_auth_rate_limits
    where window_start < now()-interval '7 days';
  get diagnostics rate_count=row_count;

  delete from public.app_auth_sessions
    where started_at < now()-interval '30 days';
  get diagnostics session_count=row_count;

  delete from public.notifications_outbox
    where (status='sent' and sent_at < now()-interval '30 days')
       or (status in ('failed','dead') and created_at < now()-interval '90 days');
  get diagnostics outbox_count=row_count;

  return jsonb_build_object(
    'telegram_nonces_deleted',nonce_count,
    'rate_limits_deleted',rate_count,
    'sessions_deleted',session_count,
    'outbox_rows_deleted',outbox_count
  );
end
$$;
revoke all on function public.purge_expired_operational_data() from public, anon, authenticated;
grant execute on function public.purge_expired_operational_data() to service_role;

-- Remove empty couple containers after the final account/member is deleted.
create or replace function public.cleanup_empty_couple()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if not exists(
    select 1 from public.couple_members
    where couple_id=old.couple_id
  ) then
    delete from public.couples where id=old.couple_id;
  end if;
  return old;
end
$$;
create trigger cleanup_empty_couple_after_member_delete
after delete on public.couple_members
for each row execute function public.cleanup_empty_couple();
revoke all on function public.cleanup_empty_couple() from public, anon, authenticated;

-- Private profile photo bucket. Objects are stored at <auth.uid()>/<random-file>.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('profile-photos','profile-photos',false,5242880,
  array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=5242880,
  allowed_mime_types=excluded.allowed_mime_types;

-- Supabase Storage owns this table and enables RLS by default; do not ALTER it here.
create policy profile_photos_read on storage.objects
  for select using (
    bucket_id='profile-photos'
    and array_length(storage.foldername(name),1)=1
    and (
      (storage.foldername(name))[1]=(select auth.uid())::text
      or exists(
        select 1
        from public.couple_members own
        join public.couple_members partner on partner.couple_id=own.couple_id
        where own.user_id=(select auth.uid()) and own.left_at is null
          and partner.left_at is null
          and partner.user_id::text=(storage.foldername(name))[1]
      )
    )
  );
create policy profile_photos_insert on storage.objects
  for insert with check (
    bucket_id='profile-photos'
    and array_length(storage.foldername(name),1)=1
    and (storage.foldername(name))[1]=(select auth.uid())::text
  );
create policy profile_photos_update on storage.objects
  for update using (
    bucket_id='profile-photos'
    and array_length(storage.foldername(name),1)=1
    and (storage.foldername(name))[1]=(select auth.uid())::text
  ) with check (
    bucket_id='profile-photos'
    and array_length(storage.foldername(name),1)=1
    and (storage.foldername(name))[1]=(select auth.uid())::text
  );
create policy profile_photos_delete on storage.objects
  for delete using (
    bucket_id='profile-photos'
    and array_length(storage.foldername(name),1)=1
    and (storage.foldername(name))[1]=(select auth.uid())::text
  );
grant usage on schema storage to authenticated;
grant select,insert,update,delete on storage.objects to authenticated;

-- The auth admin endpoint calls this service-only function before deleting auth.users.
create or replace function public.prepare_account_deletion(p_user uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
begin
  if not exists(select 1 from auth.users where id=p_user) then
    raise exception 'account_not_found';
  end if;
  perform public.leave_couple(p_user);
end
$$;
revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
