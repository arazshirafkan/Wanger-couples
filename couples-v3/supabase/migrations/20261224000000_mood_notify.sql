-- Neutral "you have an update" for the partner, only if the author consented; at most one per hour.
create function public.notify_mood() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications_outbox(user_id,kind,dedupe_key)
  select m.user_id,'update','mood:'||m.user_id||':'||to_char(now(),'YYYYMMDDHH24') from public.couple_members m
  where m.couple_id=new.couple_id and m.left_at is null and m.user_id<>new.user_id
    and exists(select 1 from public.sharing_consents s where s.user_id=new.user_id and s.couple_id=new.couple_id and s.scope='mood' and s.granted)
  on conflict(dedupe_key) do nothing;
  return null; end $$;
revoke execute on function public.notify_mood() from public, anon, authenticated;
create trigger notify_mood after insert on public.mood_updates for each row execute function public.notify_mood();
