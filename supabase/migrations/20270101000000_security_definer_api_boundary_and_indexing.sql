-- Harden the exposed RPC boundary: SECURITY DEFINER implementations live in
-- the non-exposed private schema; public PostgREST endpoints are invoker wrappers.
create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated,service_role;

alter function public.can_view_mood(uuid,uuid) set schema private;
alter function public.get_couple_context() set schema private;
alter function public.get_couple_context_v2() set schema private;
alter function public.get_daily_question() set schema private;
alter function public.get_miss_you_counts() set schema private;
alter function public.get_my_couple_lifecycle() set schema private;
alter function public.get_my_invitation_history() set schema private;
alter function public.get_my_notification_preferences() set schema private;
alter function public.get_my_relationship_history() set schema private;
alter function public.has_answer_for_day(uuid,date) set schema private;
alter function public.is_active_member(uuid) set schema private;
alter function public.leave_my_couple() set schema private;
alter function public.partner_cycle_view(uuid) set schema private;
alter function public.revoke_my_invitation(uuid) set schema private;
alter function public.send_miss_you() set schema private;
alter function public.set_consent(uuid,text,boolean) set schema private;
alter function public.set_my_notification_preferences(text,time,time,text[]) set schema private;
alter function public.set_question_preferences(text,time,boolean) set schema private;
alter function public.set_relationship_start_date(uuid,date) set schema private;
alter function public.submit_daily_answer(text) set schema private;
alter function public.update_my_preferences(text,text,date) set schema private;

revoke all on function private.can_view_mood(uuid,uuid),private.get_couple_context(),private.get_couple_context_v2(),
 private.get_daily_question(),private.get_miss_you_counts(),private.get_my_couple_lifecycle(),
 private.get_my_invitation_history(),private.get_my_notification_preferences(),private.get_my_relationship_history(),
 private.has_answer_for_day(uuid,date),private.is_active_member(uuid),private.leave_my_couple(),
 private.partner_cycle_view(uuid),private.revoke_my_invitation(uuid),private.send_miss_you(),
 private.set_consent(uuid,text,boolean),private.set_my_notification_preferences(text,time,time,text[]),
 private.set_question_preferences(text,time,boolean),private.set_relationship_start_date(uuid,date),
 private.submit_daily_answer(text),private.update_my_preferences(text,text,date) from public,anon;
grant execute on function private.can_view_mood(uuid,uuid),private.get_couple_context(),private.get_couple_context_v2(),
 private.get_daily_question(),private.get_miss_you_counts(),private.get_my_couple_lifecycle(),
 private.get_my_invitation_history(),private.get_my_notification_preferences(),private.get_my_relationship_history(),
 private.has_answer_for_day(uuid,date),private.is_active_member(uuid),private.leave_my_couple(),
 private.partner_cycle_view(uuid),private.revoke_my_invitation(uuid),private.send_miss_you(),
 private.set_consent(uuid,text,boolean),private.set_my_notification_preferences(text,time,time,text[]),
 private.set_question_preferences(text,time,boolean),private.set_relationship_start_date(uuid,date),
 private.submit_daily_answer(text),private.update_my_preferences(text,text,date) to authenticated;

create function public.can_view_mood(u uuid,c uuid) returns boolean language sql stable security invoker set search_path='' as $$ select private.can_view_mood(u,c) $$;
create function public.get_couple_context() returns table(couple_id uuid,relationship_start_date date,partner_id uuid,partner_display_name text,partner_nickname text) language sql stable security invoker set search_path='' as $$ select * from private.get_couple_context() $$;
create function public.get_couple_context_v2() returns table(couple_id uuid,relationship_start_date date,partner_id uuid,partner_display_name text,partner_nickname text,partner_photo_path text) language sql stable security invoker set search_path='' as $$ select * from private.get_couple_context_v2() $$;
create function public.get_daily_question() returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_daily_question() $$;
create function public.get_miss_you_counts() returns table(my_count bigint,partner_count bigint,sent_today boolean) language sql stable security invoker set search_path='' as $$ select * from private.get_miss_you_counts() $$;
create function public.get_my_couple_lifecycle() returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_my_couple_lifecycle() $$;
create function public.get_my_invitation_history() returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_my_invitation_history() $$;
create function public.get_my_notification_preferences() returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_my_notification_preferences() $$;
create function public.get_my_relationship_history() returns jsonb language sql stable security invoker set search_path='' as $$ select private.get_my_relationship_history() $$;
create function public.has_answer_for_day(p_couple uuid,p_day date) returns boolean language sql stable security invoker set search_path='' as $$ select private.has_answer_for_day(p_couple,p_day) $$;
create function public.is_active_member(c uuid) returns boolean language sql stable security invoker set search_path='' as $$ select private.is_active_member(c) $$;
create function public.leave_my_couple() returns void language sql security invoker set search_path='' as $$ select private.leave_my_couple() $$;
create function public.partner_cycle_view(p_couple uuid) returns table(cycle_day integer,phase text,is_estimate boolean) language sql stable security invoker set search_path='' as $$ select * from private.partner_cycle_view(p_couple) $$;
create function public.revoke_my_invitation(p_invitation uuid) returns void language sql security invoker set search_path='' as $$ select private.revoke_my_invitation(p_invitation) $$;
create function public.send_miss_you() returns table(my_count bigint,partner_count bigint,sent_today boolean) language sql security invoker set search_path='' as $$ select * from private.send_miss_you() $$;
create function public.set_consent(p_couple uuid,p_scope text,p_granted boolean) returns void language sql security invoker set search_path='' as $$ select private.set_consent(p_couple,p_scope,p_granted) $$;
create function public.set_my_notification_preferences(p_timezone text,p_quiet_hours_start time,p_quiet_hours_end time,p_enabled_kinds text[]) returns void language sql security invoker set search_path='' as $$ select private.set_my_notification_preferences(p_timezone,p_quiet_hours_start,p_quiet_hours_end,p_enabled_kinds) $$;
create function public.set_question_preferences(p_timezone text,p_delivery_time time,p_enabled boolean) returns void language sql security invoker set search_path='' as $$ select private.set_question_preferences(p_timezone,p_delivery_time,p_enabled) $$;
create function public.set_relationship_start_date(p_couple uuid,p_date date) returns void language sql security invoker set search_path='' as $$ select private.set_relationship_start_date(p_couple,p_date) $$;
create function public.submit_daily_answer(p_body text) returns jsonb language sql security invoker set search_path='' as $$ select private.submit_daily_answer(p_body) $$;
create function public.update_my_preferences(p_timezone text,p_locale text,p_relationship_start_date date) returns void language sql security invoker set search_path='' as $$ select private.update_my_preferences(p_timezone,p_locale,p_relationship_start_date) $$;

revoke all on function public.can_view_mood(uuid,uuid),public.get_couple_context(),public.get_couple_context_v2(),
 public.get_daily_question(),public.get_miss_you_counts(),public.get_my_couple_lifecycle(),
 public.get_my_invitation_history(),public.get_my_notification_preferences(),public.get_my_relationship_history(),
 public.has_answer_for_day(uuid,date),public.is_active_member(uuid),public.leave_my_couple(),
 public.partner_cycle_view(uuid),public.revoke_my_invitation(uuid),public.send_miss_you(),
 public.set_consent(uuid,text,boolean),public.set_my_notification_preferences(text,time,time,text[]),
 public.set_question_preferences(text,time,boolean),public.set_relationship_start_date(uuid,date),
 public.submit_daily_answer(text),public.update_my_preferences(text,text,date) from public,anon,authenticated;
grant execute on function public.can_view_mood(uuid,uuid),public.get_couple_context(),public.get_couple_context_v2(),
 public.get_daily_question(),public.get_miss_you_counts(),public.get_my_couple_lifecycle(),
 public.get_my_invitation_history(),public.get_my_notification_preferences(),public.get_my_relationship_history(),
 public.has_answer_for_day(uuid,date),public.is_active_member(uuid),public.leave_my_couple(),
 public.partner_cycle_view(uuid),public.revoke_my_invitation(uuid),public.send_miss_you(),
 public.set_consent(uuid,text,boolean),public.set_my_notification_preferences(text,time,time,text[]),
 public.set_question_preferences(text,time,boolean),public.set_relationship_start_date(uuid,date),
 public.submit_daily_answer(text),public.update_my_preferences(text,text,date) to authenticated;

-- Tables that are intentionally service-role-only get explicit deny-all client policies.
create policy couples_deny_client on public.couples for all to anon,authenticated using(false) with check(false);
create policy invitations_deny_client on public.invitations for all to anon,authenticated using(false) with check(false);
create policy miss_you_signals_deny_client on public.miss_you_signals for all to anon,authenticated using(false) with check(false);
create policy notification_preferences_deny_client on public.notification_preferences for all to anon,authenticated using(false) with check(false);
create policy notifications_outbox_deny_client on public.notifications_outbox for all to anon,authenticated using(false) with check(false);
create policy telegram_auth_nonces_deny_client on public.telegram_auth_nonces for all to anon,authenticated using(false) with check(false);
create policy telegram_auth_rate_limits_deny_client on public.telegram_auth_rate_limits for all to anon,authenticated using(false) with check(false);

-- Cover every FK reported by the database linter.
create index if not exists answers_user_id_idx on public.answers(user_id);
create index if not exists diary_entries_author_id_idx on public.diary_entries(author_id);
create index if not exists diary_entries_couple_id_idx on public.diary_entries(couple_id);
create index if not exists events_couple_id_idx on public.events(couple_id);
create index if not exists events_created_by_idx on public.events(created_by);
create index if not exists invitations_couple_id_idx on public.invitations(couple_id);
create index if not exists invitations_created_by_idx on public.invitations(created_by);
create index if not exists invitations_used_by_idx on public.invitations(used_by);
create index if not exists miss_you_signals_user_id_idx on public.miss_you_signals(user_id);
create index if not exists mood_updates_user_id_idx on public.mood_updates(user_id);
create index if not exists notifications_outbox_user_id_idx on public.notifications_outbox(user_id);
create index if not exists question_log_question_id_idx on public.question_log(question_id);
create index if not exists relationship_membership_events_couple_id_idx on public.relationship_membership_events(couple_id);
create index if not exists sharing_consent_events_couple_id_idx on public.sharing_consent_events(couple_id);
create index if not exists sharing_consents_couple_id_idx on public.sharing_consents(couple_id);
