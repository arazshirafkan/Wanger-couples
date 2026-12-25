-- Turning mood sharing ON must not reveal moods written while it was OFF.
create function public.mood_visible(u uuid, c uuid, ts timestamptz) returns boolean language sql stable security definer set search_path='' as $$
  select public.is_active_member(c) and exists(select 1 from public.sharing_consents
    where user_id=u and couple_id=c and scope='mood' and granted and granted_at<=ts) $$;
revoke execute on function public.mood_visible(uuid,uuid,timestamptz) from public, anon;
grant execute on function public.mood_visible(uuid,uuid,timestamptz) to authenticated, service_role;
drop policy mo_sel on public.mood_updates;
create policy mo_sel on public.mood_updates for select using (user_id=(select auth.uid()) or public.mood_visible(user_id,couple_id,created_at));
-- The client must not choose timestamps.
revoke insert on public.mood_updates from authenticated;
grant insert(couple_id,user_id,emoji,label,activity,note) on public.mood_updates to authenticated;
-- Export was missing symptoms, events and consents.
create or replace function public.export_my_data() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'profile',(select to_jsonb(p) from public.profiles p where id=(select auth.uid())),
    'diary',(select coalesce(jsonb_agg(to_jsonb(d)),'[]') from public.diary_entries d where author_id=(select auth.uid())),
    'moods',(select coalesce(jsonb_agg(to_jsonb(m)),'[]') from public.mood_updates m where user_id=(select auth.uid())),
    'cycle_records',(select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.cycle_records c where user_id=(select auth.uid())),
    'cycle_symptoms',(select coalesce(jsonb_agg(to_jsonb(s)),'[]') from public.cycle_symptoms s where user_id=(select auth.uid())),
    'events',(select coalesce(jsonb_agg(to_jsonb(e)),'[]') from public.events e where created_by=(select auth.uid())),
    'consents',(select coalesce(jsonb_agg(to_jsonb(k)),'[]') from public.sharing_consents k where user_id=(select auth.uid())),
    'answers',(select coalesce(jsonb_agg(to_jsonb(a)),'[]') from public.answers a where user_id=(select auth.uid()))) $$;
