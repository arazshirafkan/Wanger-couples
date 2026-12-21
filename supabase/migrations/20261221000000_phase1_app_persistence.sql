-- Phase 1: authenticated client persistence helpers.
-- All reads/writes remain scoped to auth.uid() and active couple membership.

alter table public.couples
  add column relationship_start_date date;

create index mood_updates_couple_created_at
  on public.mood_updates(couple_id, created_at desc);

create function public.get_couple_context()
returns table(
  couple_id uuid,
  relationship_start_date date,
  partner_id uuid,
  partner_display_name text,
  partner_nickname text
)
language sql
stable
security definer
set search_path=''
as $$
  select c.id,
         c.relationship_start_date,
         partner.user_id,
         p.display_name,
         p.nickname
  from public.couple_members own
  join public.couples c on c.id = own.couple_id
  left join public.couple_members partner
    on partner.couple_id = own.couple_id
   and partner.left_at is null
   and partner.user_id <> (select auth.uid())
  left join public.profiles p on p.id = partner.user_id
  where own.user_id = (select auth.uid())
    and own.left_at is null
  limit 1
$$;

create function public.set_relationship_start_date(
  p_couple uuid,
  p_date date
)
returns void
language plpgsql
security definer
set search_path=''
as $$
begin
  if not public.is_active_member(p_couple) then
    raise exception 'not_member';
  end if;
  if p_date is not null and p_date > (now() at time zone 'UTC')::date then
    raise exception 'relationship_date_in_future';
  end if;
  update public.couples
     set relationship_start_date = p_date
   where id = p_couple;
end
$$;

revoke all on function public.get_couple_context() from public, anon;
revoke all on function public.set_relationship_start_date(uuid,date) from public, anon;
grant execute on function public.get_couple_context() to authenticated;
grant execute on function public.set_relationship_start_date(uuid,date) to authenticated;
