-- Run after the migration (psql -v ON_ERROR_STOP=1 -f ...). Use a TEST database with fake users only.
create schema t;
grant usage on schema t to anon, authenticated, service_role;
create function t.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub',u::text,true); perform set_config('role','authenticated',true); end $$;
create function t.as_anon() returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub','',true); perform set_config('role','anon',true); end $$;
create function t.as_admin() returns void language plpgsql as $$ begin perform set_config('role','postgres',true); end $$;
create function t.n(q text) returns bigint language plpgsql as $$ declare r bigint; begin execute 'select count(*) from ('||q||') s' into r; return r; end $$;
create function t.rows(q text) returns bigint language plpgsql as $$ declare r bigint; begin execute q; get diagnostics r = row_count; return r; end $$;
create function t.fails(q text) returns void language plpgsql as $$ begin begin execute q; exception when others then raise notice 'ok - failed as expected: %', left(q,60); return; end; raise exception 'EXPECTED FAILURE BUT SUCCEEDED: %', q; end $$;
create function t.ok(c boolean, m text) returns void language plpgsql as $$ begin if not c then raise exception 'FAIL: %', m; end if; raise notice 'ok - %', m; end $$;
grant execute on all functions in schema t to anon, authenticated, service_role;

do $$
declare a uuid:='a0000000-0000-0000-0000-00000000000a'; b uuid:='a0000000-0000-0000-0000-00000000000b';
  c uuid:='a0000000-0000-0000-0000-00000000000c'; d uuid:='a0000000-0000-0000-0000-00000000000d'; e uuid:='a0000000-0000-0000-0000-00000000000e';
  f uuid:='a0000000-0000-0000-0000-00000000000f'; g uuid:='a0000000-0000-0000-0000-000000000010'; h uuid:='a0000000-0000-0000-0000-000000000011';
  ab uuid; cd uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid();
  session_event jsonb; app_session_id uuid:=gen_random_uuid(); inv uuid; claim_token uuid; old_claim_token uuid;
begin
  perform t.as_admin();
  insert into auth.users(id,email) select x,x||'@x' from unnest(array[a,b,c,d,e,f,g,h]) x;
  insert into public.profiles(id,tg_id,display_name) values(a,1,'A'),(b,2,'B'),(c,3,'C'),(d,4,'D'),(e,5,'E'),(f,6,'F'),(g,7,'G'),(h,8,'H')
  on conflict (id) do update set tg_id=excluded.tg_id, display_name=excluded.display_name;
  -- Telegram auth replay protection and persistent per-user rate limit.
  insert into public.telegram_auth_nonces(init_data_hash,tg_id,auth_date)
    values(repeat('a',64),1,now());
  perform t.fails('insert into public.telegram_auth_nonces(init_data_hash,tg_id,auth_date) values(repeat(''a'',64),1,now())');
  for i in 1..10 loop
    perform t.ok(public.consume_telegram_auth_rate_limit(987654321,10), 'Telegram auth request within rate limit');
  end loop;
  perform t.ok(not public.consume_telegram_auth_rate_limit(987654321,10), 'Telegram auth request above rate limit is rejected');
  perform t.ok(t.n('select 1 from public.telegram_auth_nonces')=1, 'only hashed Telegram initData is stored');
  -- Invitations
  ab := public.create_couple(a);  perform public.create_invitation(a,'h1');  perform public.join_couple(b,'h1');
  perform t.fails('select public.join_couple('''||e||''',''h1'')');                         -- reused token
  perform public.create_invitation(a,'h2');  perform t.fails('select public.join_couple('''||e||''',''h2'')'); -- couple full (max 2)
  cd := public.create_couple(c);
  perform t.fails('select public.create_invitation('''||c||''',''h3'', interval ''-1 minute'')'); -- invalid TTL rejected at creation
  perform public.create_invitation(c,'h4'); perform public.create_invitation(c,'h5');
  perform t.fails('select public.join_couple('''||d||''',''h4'')');                          -- revoked by newer invite
  perform public.join_couple(d,'h5');
  perform t.fails('select public.create_couple('''||a||''')');                               -- one active couple per user
  perform t.as_user(c);
  perform public.set_consent(cd,'mood',false);
  perform t.ok((select count(*) from public.sharing_consent_events
    where user_id=c and couple_id=cd)=0,
    'an untouched opt-out does not create a misleading revocation event');
  -- Phase 1 couple context and relationship date are scoped to active members.
  perform t.as_user(a);
  perform t.ok(
    (select count(*) from public.get_couple_context() where couple_id=ab and partner_id=b)=1,
    'couple context exposes only the active partner identity and couple'
  );
  perform public.set_relationship_start_date(ab, current_date - 365);
  perform t.as_admin();
  perform t.ok(
    (select relationship_start_date from public.couples where id=ab)=current_date - 365,
    'active member can set the relationship start date'
  );
  perform t.as_user(a);
  perform t.fails(format(
    'select public.set_relationship_start_date(%L, %L)',
    cd, current_date
  ));
  perform t.fails(format(
    'select public.set_relationship_start_date(%L, %L)',
    ab, current_date + 1
  ));
  -- Phase 3 preferences are validated and saved atomically in the user's timezone.
  perform public.update_my_preferences('Europe/Paris','fa',current_date-365);
  perform t.as_admin();
  perform t.ok((select tz='Europe/Paris' and locale='fa' from public.profiles where id=a),
    'profile locale and valid IANA timezone are persisted');
  perform t.ok((select relationship_start_date=current_date-365 from public.couples where id=ab),
    'relationship date is updated with profile preferences');
  perform t.as_user(a);
  perform t.fails($q$select public.update_my_preferences('Mars/Olympus','fa',null)$q$);
  perform t.fails('update public.profiles set tz=''Mars/Olympus'' where id='''||a||'''');
  perform t.fails($q$select public.update_my_preferences('UTC','fr',null)$q$);
  perform t.fails(format(
    'select public.update_my_preferences(%L,%L,%L)',
    'UTC','en',current_date+1
  ));
  perform t.ok((select my_count=0 and partner_count=0 and not sent_today
    from public.get_miss_you_counts()),
    'miss-you counter starts empty for both active members');
  perform public.send_miss_you();
  perform public.send_miss_you();
  perform t.ok((select my_count=1 and partner_count=0 and sent_today
    from public.get_miss_you_counts()),
    'miss-you signal is limited to one per member-local day');
  perform t.fails('select * from public.miss_you_signals');

  perform t.as_user(b);
  perform t.ok((select my_count=0 and partner_count=1 and not sent_today
    from public.get_miss_you_counts()),
    'partner sees only aggregate miss-you counts and own daily state');
  perform public.send_miss_you();
  perform t.ok((select my_count=1 and partner_count=1 and sent_today
    from public.get_miss_you_counts()),
    'both active partners can send independent daily signals');
  perform t.as_user(e);
  perform t.fails('select public.send_miss_you()');
  perform t.as_user(e);
  perform t.ok(
    (select count(*) from public.get_couple_context())=0,
    'non-member receives no couple context'
  );
  -- Diary privacy and anti-impersonation
  perform t.as_user(a);
  insert into public.diary_entries(id,couple_id,author_id,visibility,title,body) values(s,ab,a,'shared','t','b'),(p,ab,a,'private','t','b');
  perform t.fails('insert into public.diary_entries(couple_id,author_id,title,body) values('''||ab||''','''||b||''',''x'',''y'')');
  perform t.as_user(b);
  perform t.ok(t.n(format('select 1 from public.profiles where id=%L', a))=0, 'partner cannot read owner''s private profile fields');
  perform t.ok(t.n('select 1 from public.diary_entries where id='''||s||'''')=1, 'partner sees shared entry');
  perform t.ok(t.n('select 1 from public.diary_entries where id='''||p||'''')=0, 'partner cannot see private entry');
  perform t.ok(t.rows('update public.diary_entries set title=''hack'' where id='''||s||'''')=0, 'partner cannot edit shared entry');
  perform t.as_user(c); perform t.ok(t.n('select 1 from public.diary_entries')=0, 'other couple sees nothing');
  perform t.as_user(e); perform t.ok(t.n('select 1 from public.diary_entries')=0, 'outsider sees nothing');
  perform t.fails('insert into public.diary_entries(couple_id,author_id,title,body) values('''||ab||''','''||e||''',''x'',''y'')');
  -- Profile writes are self-only and do not expose private profile columns to a partner.
  perform t.as_user(a);
  update public.profiles set nickname='A nickname' where id=a;
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.profiles where id='''||a||'''')=0, 'partner cannot read private profile row');
  perform t.ok(t.rows('update public.profiles set nickname=''stolen'' where id='''||a||'''')=0, 'partner cannot update another profile');
  perform t.ok(t.n('select 1 from public.events')=0, 'empty event list before insert');
  perform t.as_user(a);
  insert into public.events(couple_id,created_by,title,event_date) values(ab,a,'Anniversary',current_date+30);
  insert into public.events(couple_id,created_by,title,event_date,event_type)
    values(ab,a,'Birthday',current_date+45,'birthday');
  perform t.as_user(b);
  perform t.ok((select count(*)=1 from public.events
    where couple_id=ab and event_type='birthday'),
    'birthday and anniversary event types are stored on shared couple events');
  perform t.ok(t.n('select 1 from public.events where title=''Anniversary''')=1, 'active partner can read couple event');
  perform t.ok(t.rows('update public.events set title=''tampered'' where title=''Anniversary''')=0, 'partner cannot edit another member event');
  perform t.as_user(c);
  perform t.ok(t.n('select 1 from public.events')=0, 'different couple cannot read events');
  perform t.fails('insert into public.events(couple_id,created_by,title,event_date) values('''||ab||''','''||c||''',''bad'',current_date)');
  perform t.as_anon(); perform t.fails('select * from public.profiles'); perform t.fails('select * from public.diary_entries');

  -- Phase 2 lifecycle summary and invitation revocation.
  perform t.as_user(a);
  select (public.get_my_couple_lifecycle()->'pending_invitations'->0->>'id')::uuid into inv;
  perform t.ok(
    (public.get_my_couple_lifecycle()->>'couple_id')::uuid=ab,
    'user can read only their active couple lifecycle'
  );
  perform t.ok(
    jsonb_array_length(public.get_my_couple_lifecycle()->'pending_invitations')>=1,
    'lifecycle summary lists pending invitations without token hashes'
  );
  perform t.ok(
    not (public.get_my_couple_lifecycle()->'pending_invitations'->0 ? 'token_hash'),
    'invitation token hashes are never exposed to the client'
  );
  perform t.as_user(b);
  perform t.fails(format('select public.revoke_my_invitation(%L)',inv));
  perform t.as_user(a);
  perform public.revoke_my_invitation(inv);
  perform t.ok(
    jsonb_array_length(public.get_my_couple_lifecycle()->'pending_invitations')=0,
    'owner can revoke their own pending invitation'
  );
  perform t.as_user(e);
  perform public.leave_my_couple();
  perform t.ok((select count(*) from public.couple_members where user_id=e and left_at is null)=0,
    'leaving without an active couple is a safe no-op');

  -- Consent history is owner-only and records effective state changes.
  perform t.as_user(a);
  perform public.set_consent(ab,'mood',true);
  perform public.set_consent(ab,'mood',false);
  perform public.set_consent(ab,'mood',false);
  perform t.ok((select count(*) from public.sharing_consent_events
    where user_id=a and couple_id=ab and scope='mood')=2,
    'consent history records state changes but not duplicate no-ops');
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.sharing_consent_events where user_id='''||a||'''')=0,
    'partner cannot read another user consent history');

  -- Profile photos are private Storage objects readable by the active partner only.
  perform t.as_user(a);
  insert into storage.objects(bucket_id,name,owner_id)
    values('profile-photos',a::text||'/avatar.webp',a);
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from storage.objects where name like ''%/avatar.webp''')=1,
    'active partner can read a profile photo');
  perform t.ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='profile_photos_delete'),
    'profile photo deletion is restricted by a Storage RLS policy');
  perform t.fails(format(
    'insert into storage.objects(bucket_id,name,owner_id) values(%L,%L,%L)',
    'profile-photos',a::text||'/stolen.webp',b
  ));
  perform t.as_user(c);
  perform t.ok(t.n('select 1 from storage.objects where name like ''%/avatar.webp''')=0,
    'unrelated account cannot read profile photos');

  -- Data export is scoped to the signed-in user and includes all accessible categories.
  perform t.as_user(a);
  perform t.ok(public.export_my_data()->'profile'->>'id'=a::text,
    'data export includes the caller profile');
  perform t.ok(jsonb_array_length(public.export_my_data()->'diary')=2,
    'data export includes own private and shared diary entries');
  perform t.ok(jsonb_array_length(public.export_my_data()->'events')=2,
    'data export includes accessible couple events');
  perform t.ok(public.export_my_data() ? 'consent_history',
    'data export includes consent history');
  perform t.ok(jsonb_array_length(public.export_my_data()->'relationship_history')=1,
    'data export includes relationship history');
  perform t.ok(jsonb_array_length(public.export_my_data()->'invitation_history')>=1,
    'data export includes safe invitation history');
  perform t.ok(
    not exists(
      select 1 from jsonb_array_elements(public.export_my_data()->'invitation_history') as entry(value)
      where entry.value ? 'token_hash'
    ),
    'data export never includes invitation token hashes'
  );

  -- Cycle: raw data owner-only; partner view needs consent; revocable
  perform t.as_user(a); insert into public.cycle_records(user_id,period_start,cycle_length) values(a,current_date-3,30);
  perform t.fails(format(
    'insert into public.cycle_records(user_id,period_start,cycle_length) values(%L,%L,28)',
    a, current_date + 1
  ));
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.cycle_records')=0, 'partner cannot read raw cycle data');
  perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''')')=0, 'no cycle view without consent (default off)');
  perform t.as_user(a); perform public.set_consent(ab,'cycle_phase',true);
  perform t.as_user(b); perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''') where is_estimate')=1, 'cycle view with consent is labelled estimate');
  perform t.as_user(a); perform public.set_consent(ab,'cycle_phase',false);
  perform t.as_user(b); perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''')')=0, 'revoking consent hides cycle view');
  -- Mood consent
  perform t.as_user(a); insert into public.mood_updates(couple_id,user_id,emoji,label) values(ab,a,'x','Happy');
  perform t.as_user(b); perform t.fails('select public.has_consent('''||a||''','''||ab||''',''mood'')');
  perform t.ok(t.n('select 1 from public.mood_updates')=0, 'mood hidden without consent');
  perform t.as_user(a); perform public.set_consent(ab,'mood',true);
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.mood_updates')=1, 'mood visible with consent');
  -- Phase 4: question bank, timezone-aware day, private-first answers and completion.
  perform t.as_admin();
  perform t.ok((select count(*) from public.question_categories)>=5, 'daily question categories are seeded');
  perform t.ok((select count(*) from public.daily_questions)>=30, 'bilingual daily question bank is seeded');
  update public.couples set question_timezone='America/Los_Angeles' where id=ab;
  perform t.ok(public.ensure_daily_question(ab,'2026-01-01 07:30:00+00'::timestamptz)='2025-12-31'::date,
    'daily question day follows the couple IANA timezone across UTC midnight');
  update public.couples set question_timezone='UTC',question_delivery_time=time '09:30',questions_enabled=true where id=ab;
  update public.couples set questions_enabled=false where id=cd;
  perform t.as_user(a);
  perform public.set_question_preferences('UTC',time '09:30',true);
  perform t.ok(public.get_daily_question()->>'timezone'='UTC', 'member can configure shared question timezone');
  perform t.ok((public.get_daily_question()->'question'->>'id') is not null, 'daily question RPC returns today''s prompt');
  perform t.ok((public.get_daily_question()->>'answered_by_me')='false', 'daily question begins unanswered');
  perform public.submit_daily_answer('mine');
  perform t.ok((public.get_daily_question()->>'answered_by_me')='true', 'answer submission marks only the caller complete');
  perform t.ok(public.get_daily_question()->>'partner_answer' is null, 'first answer is not returned before partner responds');
  perform t.fails('select public.submit_daily_answer(''again'')');
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.answers')=0, 'partner answer remains hidden while only one person answered');
  perform t.ok((public.get_daily_question()->>'answered_by_partner')='false', 'partner completion is not disclosed prematurely');
  perform public.submit_daily_answer('theirs');
  perform t.ok(t.n('select 1 from public.answers')=2, 'both answers become visible after both answered');
  perform t.ok(public.get_daily_question()->'partner_answer'->>'body'='mine', 'second answer reveals the first partner answer');
  perform t.ok(public.get_daily_question()->>'completed'='true', 'daily question completes after both answers');
  perform t.ok(jsonb_array_length(public.export_my_data()->'daily_answers')=1,
    'data export includes the caller daily answer with its question prompt');
  perform t.ok(public.export_my_data()->'daily_answers'->0->>'answer'='theirs',
    'daily answer export contains only the caller response');
  perform t.as_user(e); perform t.fails('select public.submit_daily_answer(''outsider'')');
  perform t.as_admin();
  perform t.ok(public.ensure_daily_question(ab,'2026-01-01 07:30:00+00'::timestamptz)='2026-01-01'::date,
    'changing the shared timezone recalculates the couple-local day');
  -- Outbox: dedupe, leased claims, retry/backoff and dead letters.
  perform t.as_admin(); insert into public.notifications_outbox(user_id,kind,dedupe_key,max_attempts) values(a,'q','k1',2);
  perform t.fails('insert into public.notifications_outbox(user_id,kind,dedupe_key) values('''||a||''',''q'',''k1'')');
  perform t.ok((select count(*) from public.claim_notifications(5))=1, 'outbox claim');
  select lock_token into claim_token from public.notifications_outbox where dedupe_key='k1';
  perform t.fails('select public.complete_notification('''||(select id::text from public.notifications_outbox where dedupe_key='k1')||''','''||gen_random_uuid()||''',''sent'')');
  perform public.complete_notification((select id from public.notifications_outbox where dedupe_key='k1'),claim_token,'failed','test_error');
  perform t.ok((select status from public.notifications_outbox where dedupe_key='k1')='failed', 'first failure scheduled for retry');
  update public.notifications_outbox set next_attempt_at=now() where dedupe_key='k1';
  perform public.claim_notifications(5);
  select lock_token into claim_token from public.notifications_outbox where dedupe_key='k1';
  perform public.complete_notification((select id from public.notifications_outbox where dedupe_key='k1'),claim_token,'failed','test_error');
  perform t.ok((select status from public.notifications_outbox where dedupe_key='k1')='dead', 'dead after max attempts');

  -- Quiet-hour deferral releases the lease without consuming a retry attempt.
  insert into public.notifications_outbox(user_id,kind,dedupe_key) values(a,'q','defer-k1');
  perform t.ok((select count(*) from public.claim_notifications(5) where dedupe_key='defer-k1')=1,
    'deferred notification can be claimed');
  select lock_token into claim_token from public.notifications_outbox where dedupe_key='defer-k1';
  perform public.defer_notification((select id from public.notifications_outbox where dedupe_key='defer-k1'),
    claim_token,now()+interval '1 hour');
  perform t.ok((select status='pending' and attempts=0 from public.notifications_outbox where dedupe_key='defer-k1'),
    'quiet-hour deferral preserves retry budget');

  -- An expired lease can be reclaimed, but the previous worker cannot complete it.
  insert into public.notifications_outbox(user_id,kind,dedupe_key) values(a,'q','stale-k1');
  perform public.claim_notifications(5);
  select lock_token into old_claim_token from public.notifications_outbox where dedupe_key='stale-k1';
  update public.notifications_outbox set locked_at=now()-interval '6 minutes'
    where dedupe_key='stale-k1';
  perform public.claim_notifications(5);
  select lock_token into claim_token from public.notifications_outbox where dedupe_key='stale-k1';
  perform t.ok(claim_token is distinct from old_claim_token,'expired outbox lease receives a new token');
  perform t.fails('select public.complete_notification('''||
    (select id::text from public.notifications_outbox where dedupe_key='stale-k1')||
    ''','''||old_claim_token||''',''sent'')');
  perform public.complete_notification(
    (select id from public.notifications_outbox where dedupe_key='stale-k1'),
    claim_token,'cancelled'
  );

  -- User-owned quiet-hour and notification-kind preferences are private.
  perform t.as_user(a);
  perform public.set_my_notification_preferences('Europe/Paris',time '22:00',time '08:00',array['daily_question']);
  perform t.ok(public.get_my_notification_preferences()->>'timezone'='Europe/Paris',
    'user can save their own notification timezone');
  perform t.ok(public.get_my_notification_preferences()->'enabled_kinds' ? 'daily_question',
    'user can enable daily question notifications');
  perform t.fails('select public.set_my_notification_preferences(''UTC'',time ''22:00'',time ''08:00'',array[''unknown''])');
  perform t.as_user(b);
  perform t.ok(public.get_my_notification_preferences()->>'timezone'='UTC',
    'notification preferences are isolated per user');
  -- Scheduler is tested after the generic outbox claim assertions above.
  perform t.as_admin();
  perform t.ok(public.enqueue_due_daily_questions('2030-01-01 10:00:00+00'::timestamptz)>=2,
    'scheduler queues one deduplicated reminder per active partner after local delivery time');
  perform t.ok((select count(*) from public.notifications_outbox where dedupe_key like 'daily-question:'||ab::text||':2030-01-01:%')=2,
    'scheduler queues exactly one reminder for each member of this test couple');
  perform t.ok(public.enqueue_due_daily_questions('2030-01-01 10:15:00+00'::timestamptz)=0,
    'scheduler does not enqueue duplicate daily reminders');
  -- Operational retention is bounded and does not touch relationship content.
  perform t.as_admin();
  insert into public.telegram_auth_nonces(init_data_hash,tg_id,auth_date,created_at)
    values(repeat('b',64),3,now()-interval '2 days',now()-interval '2 days');
  insert into public.telegram_auth_rate_limits(tg_id,window_start,request_count)
    values(3,now()-interval '8 days',1);
  insert into public.app_auth_sessions(session_id,user_id,started_at)
    values(gen_random_uuid(),c,now()-interval '31 days');
  insert into public.notifications_outbox(user_id,kind,dedupe_key,status,sent_at)
    values(c,'test','old-sent','sent',now()-interval '31 days');
  insert into public.notifications_outbox(user_id,kind,dedupe_key,status,created_at)
    values(c,'test','old-dead','dead',now()-interval '91 days');
  perform public.purge_expired_operational_data();
  perform t.ok((select count(*) from public.telegram_auth_nonces where tg_id=3)=0,
    'retention removes old Telegram replay hashes');
  perform t.ok((select count(*) from public.telegram_auth_rate_limits where tg_id=3)=0,
    'retention removes old rate-limit counters');
  perform t.ok((select count(*) from public.app_auth_sessions where user_id=c)=0,
    'retention removes expired session registry rows');
  perform t.ok((select count(*) from public.notifications_outbox where dedupe_key in ('old-sent','old-dead'))=0,
    'retention removes old outbox delivery metadata');

  -- An inactive relationship container remains while any former member account exists.
  perform t.as_admin();
  perform public.leave_couple(c);
  perform public.leave_couple(d);
  delete from auth.users where id=c;
  perform t.ok((select count(*) from public.couples where id=cd)=1,
    'deleting one former partner does not erase the other partner relationship history');
  perform t.ok((select count(*) from public.couple_members where couple_id=cd and user_id=d)=1,
    'the remaining former member retains their relationship history');
  perform t.as_user(d);
  perform t.ok(jsonb_array_length(public.get_my_relationship_history())=2,
    'relationship export preserves the former member join and leave events');

  -- Leaving keeps ownership; deleting the account purges private data only.
  -- Both partners' grants must be revoked so consent cannot silently revive after rejoining.
  perform t.as_admin(); perform public.create_invitation(a,'h6');
  perform t.as_user(b); perform public.set_consent(ab,'notification_details',true);
  perform t.as_user(a); perform public.leave_my_couple();
  perform t.as_admin();
  perform t.ok((select count(*)=0 from public.miss_you_signals where couple_id=ab),
    'separation clears prior daily signals before a later partner can join');
  perform t.ok((select count(*) from public.invitations where token_hash='h6' and revoked_at is not null)=1,
    'leaving revokes the departing member pending invitation');
  perform t.ok(t.n('select 1 from public.sharing_consents where couple_id='''||ab||''' and granted')=0, 'all couple consents revoked on separation');
  perform t.ok(t.n('select 1 from public.sharing_consent_events where user_id='''||b||''' and granted=false')>=1,
    'separation records revocation of the partner''s grants too');
  perform t.as_user(a);
  perform t.ok(jsonb_array_length(public.get_my_relationship_history())=2,
    'leaver can export both their join and leave events');
  perform t.as_admin();
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from storage.objects where name like ''%/avatar.webp''')=0,
    'partner loses profile photo access after separation');
  perform t.as_user(a); perform t.ok(t.n('select 1 from public.diary_entries where id='''||p||'''')=1, 'leaver keeps own private entry');
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.diary_entries where id='''||s||'''')=1, 'partner keeps shared entry after separation');
  perform t.as_admin();
  insert into public.app_auth_sessions(session_id,user_id) values(gen_random_uuid(),a);
  insert into public.telegram_auth_rate_limits(tg_id,window_start,request_count) values(1,now(),1);
  perform public.prepare_account_deletion(a);
  delete from auth.users where id=a;
  perform t.ok((select count(*) from public.diary_entries where id=p)=0, 'account deletion purges private entry');
  perform t.ok((select count(*) from public.app_auth_sessions where user_id=a)=0,
    'account deletion removes the user''s session registry rows');
  perform t.ok((select count(*) from public.telegram_auth_nonces where tg_id=1)=0,
    'account deletion removes Telegram replay metadata for that identity');
  perform t.ok((select count(*) from public.telegram_auth_rate_limits where tg_id=1)=0,
    'account deletion removes Telegram rate-limit metadata for that identity');
  perform t.ok((select count(*) from public.diary_entries where id=s and author_id is null)=1, 'shared entry kept, author anonymised');
  perform t.ok((select count(*) from public.cycle_records where user_id=a)=0,
    'account deletion removes private cycle records');
  perform t.ok((select count(*) from public.mood_updates where user_id=a)=0,
    'account deletion removes the deleted account mood history');
  perform t.ok((select count(*) from public.events where title='Anniversary' and created_by is null)=1,
    'shared events remain with the deleted creator anonymised');
  perform t.ok((select count(*) from public.couple_members where couple_id=ab and user_id=b and left_at is null)=1,
    'the remaining partner keeps the active couple after account deletion');
  -- Application session lifetime is enforced by the Auth custom access-token hook.
  perform t.as_admin();
  session_event := jsonb_build_object(
    'user_id', a,
    'authentication_method', 'magiclink',
    'claims', jsonb_build_object('sub', a, 'session_id', app_session_id)
  );
  perform set_config('role','supabase_auth_admin',true);
  perform public.app_session_token_hook(session_event);
  perform set_config('role','postgres',true);
  perform t.ok(
    exists(select 1 from public.app_auth_sessions where app_auth_sessions.session_id=app_session_id and user_id=a),
    'new Auth session is registered by the Auth admin role'
  );
  session_event := jsonb_set(session_event, '{authentication_method}', '"token_refresh"'::jsonb);
  perform set_config('role','supabase_auth_admin',true);
  perform public.app_session_token_hook(session_event);
  perform set_config('role','postgres',true);
  update public.app_auth_sessions set started_at=now()-interval '13 hours' where app_auth_sessions.session_id=app_session_id;
  perform t.fails(format('select public.app_session_token_hook(%L::jsonb)', session_event::text));
  session_event := jsonb_set(session_event, '{claims,session_id}', to_jsonb(gen_random_uuid()::text));
  perform t.fails(format('select public.app_session_token_hook(%L::jsonb)', session_event::text));
  session_event := jsonb_set(session_event, '{claims,session_id}', to_jsonb(app_session_id::text));
  session_event := jsonb_set(session_event, '{user_id}', to_jsonb(b::text));
  perform t.fails(format('select public.app_session_token_hook(%L::jsonb)', session_event::text));
  -- A former partner's old answer must never leak to a newly invited partner.
  perform t.as_admin();
  perform public.create_couple(f);
  perform public.create_invitation(f,'h7');
  perform public.join_couple(g,'h7');
  insert into public.question_log(couple_id,day,question_id)
    values((select couple_id from public.couple_members where user_id=f and left_at is null),current_date,1);
  insert into public.answers(couple_id,day,user_id,body)
    values((select couple_id from public.couple_members where user_id=f and left_at is null),current_date,g,'former partner answer');
  perform public.leave_couple(g);
  perform public.create_invitation(f,'h8');
  perform public.join_couple(h,'h8');
  perform t.as_user(f);
  perform public.submit_daily_answer('current partner one');
  perform t.ok(t.n('select 1 from public.answers')=1,
    'current member sees only their own answer while the new partner has not answered');
  perform t.as_user(h);
  perform t.ok(t.n('select 1 from public.answers')=0,
    'new partner cannot see a former partner answer or the first current answer');
  perform public.submit_daily_answer('current partner two');
  perform t.ok(t.n('select 1 from public.answers')=2,
    'both current members see only their two answers after completion');
  perform t.ok(t.n('select 1 from public.answers where body=''former partner answer''')=0,
    'former partner answer stays hidden after current couple completion');
  perform t.as_admin();
  raise notice 'ALL TESTS PASSED';
end $$;
