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
  ab uuid; cd uuid; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid();
begin
  perform t.as_admin();
  insert into auth.users(id,email) select x,x||'@x' from unnest(array[a,b,c,d,e]) x;
  insert into public.profiles(id,tg_id,display_name) values(a,1,'A'),(b,2,'B'),(c,3,'C'),(d,4,'D'),(e,5,'E');
  -- Invitations
  ab := public.create_couple(a);  perform public.create_invitation(a,'h1');  perform public.join_couple(b,'h1');
  perform t.fails('select public.join_couple('''||e||''',''h1'')');                         -- reused token
  perform public.create_invitation(a,'h2');  perform t.fails('select public.join_couple('''||e||''',''h2'')'); -- couple full (max 2)
  cd := public.create_couple(c);
  perform public.create_invitation(c,'h3', interval '-1 minute'); perform t.fails('select public.join_couple('''||d||''',''h3'')'); -- expired
  perform public.create_invitation(c,'h4'); perform public.create_invitation(c,'h5');
  perform t.fails('select public.join_couple('''||d||''',''h4'')');                          -- revoked by newer invite
  perform public.join_couple(d,'h5');
  perform t.fails('select public.create_couple('''||a||''')');                               -- one active couple per user
  -- Diary privacy and anti-impersonation
  perform t.as_user(a);
  insert into public.diary_entries(id,couple_id,author_id,visibility,title,body) values(s,ab,a,'shared','t','b'),(p,ab,a,'private','t','b');
  perform t.fails('insert into public.diary_entries(couple_id,author_id,title,body) values('''||ab||''','''||b||''',''x'',''y'')');
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.diary_entries where id='''||s||'''')=1, 'partner sees shared entry');
  perform t.ok(t.n('select 1 from public.diary_entries where id='''||p||'''')=0, 'partner cannot see private entry');
  perform t.ok(t.rows('update public.diary_entries set title=''hack'' where id='''||s||'''')=0, 'partner cannot edit shared entry');
  perform t.as_user(c); perform t.ok(t.n('select 1 from public.diary_entries')=0, 'other couple sees nothing');
  perform t.as_user(e); perform t.ok(t.n('select 1 from public.diary_entries')=0, 'outsider sees nothing');
  perform t.fails('insert into public.diary_entries(couple_id,author_id,title,body) values('''||ab||''','''||e||''',''x'',''y'')');
  perform t.as_anon(); perform t.fails('select * from public.profiles'); perform t.fails('select * from public.diary_entries');
  -- Cycle: raw data owner-only; partner view needs consent; revocable
  perform t.as_user(a); insert into public.cycle_records(user_id,period_start,cycle_length) values(a,current_date-3,30);
  perform t.as_user(b);
  perform t.ok(t.n('select 1 from public.cycle_records')=0, 'partner cannot read raw cycle data');
  perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''')')=0, 'no cycle view without consent (default off)');
  perform t.as_user(a); perform public.set_consent(ab,'cycle_phase',true);
  perform t.as_user(b); perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''') where is_estimate')=1, 'cycle view with consent is labelled estimate');
  perform t.as_user(a); perform public.set_consent(ab,'cycle_phase',false);
  perform t.as_user(b); perform t.ok(t.n('select * from public.partner_cycle_view('''||ab||''')')=0, 'revoking consent hides cycle view');
  -- Mood consent
  perform t.as_user(a); insert into public.mood_updates(couple_id,user_id,emoji,label) values(ab,a,'x','Happy');
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.mood_updates')=0, 'mood hidden without consent');
  perform t.as_admin(); insert into public.mood_updates(couple_id,user_id,emoji,label,created_at) values(ab,a,'x','Old',now()-interval '1 day');
  perform t.as_user(a); perform public.set_consent(ab,'mood',true);
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.mood_updates')=1, 'mood visible with consent');
  -- Daily answers: private until both answered, one answer only, members only
  perform t.as_admin(); insert into public.question_log(couple_id,day,question_id) values(ab,current_date,1);
  perform t.as_user(a); insert into public.answers(couple_id,day,user_id,body) values(ab,current_date,a,'mine');
  perform t.fails('insert into public.answers(couple_id,day,user_id,body) values('''||ab||''',current_date,'''||a||''',''again'')');
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.answers')=0, 'answer hidden until partner answers');
  insert into public.answers(couple_id,day,user_id,body) values(ab,current_date,b,'theirs');
  perform t.ok(t.n('select 1 from public.answers')=2, 'both answers visible after both answered');
  perform t.as_user(e); perform t.fails('insert into public.answers(couple_id,day,user_id,body) values('''||ab||''',current_date,'''||e||''',''x'')');
  -- Outbox: dedupe, retry/backoff, dead letter
  perform t.as_admin(); insert into public.notifications_outbox(user_id,kind,dedupe_key,max_attempts) values(a,'q','k1',2);
  perform t.fails('insert into public.notifications_outbox(user_id,kind,dedupe_key) values('''||a||''',''q'',''k1'')');
  perform t.ok((select count(*) from public.claim_notifications(5))=1, 'outbox claim');
  perform public.complete_notification((select id from public.notifications_outbox where dedupe_key='k1'),false,'boom');
  perform t.ok((select status from public.notifications_outbox where dedupe_key='k1')='failed', 'first failure scheduled for retry');
  update public.notifications_outbox set next_attempt_at=now() where dedupe_key='k1';
  perform public.claim_notifications(5); perform public.complete_notification((select id from public.notifications_outbox where dedupe_key='k1'),false,'boom');
  perform t.ok((select status from public.notifications_outbox where dedupe_key='k1')='dead', 'dead after max attempts');
  -- Leaving keeps ownership; deleting the account purges private data only
  perform public.leave_couple(a);
  perform t.as_user(a); perform t.ok(t.n('select 1 from public.diary_entries where id='''||p||'''')=1, 'leaver keeps own private entry');
  perform t.ok(t.n('select * from public.sharing_consents where granted')=0, 'consents revoked on leave');
  perform t.as_user(b); perform t.ok(t.n('select 1 from public.diary_entries where id='''||s||'''')=1, 'partner keeps shared entry after separation');
  perform t.as_admin(); delete from auth.users where id=a;
  perform t.ok((select count(*) from public.diary_entries where id=p)=0, 'account deletion purges private entry');
  perform t.ok((select count(*) from public.diary_entries where id=s and author_id is null)=1, 'shared entry kept, author anonymised');
  raise notice 'ALL TESTS PASSED';
end $$;

do $$
declare b uuid:='a0000000-0000-0000-0000-00000000000b'; c uuid:='a0000000-0000-0000-0000-00000000000c';
  d uuid:='a0000000-0000-0000-0000-00000000000d'; e uuid:='a0000000-0000-0000-0000-00000000000e';
begin
  perform t.as_admin(); perform public.create_invitation(b,'h9');
  perform t.fails('select public.join_couple('''||e||''',''h9'')');   -- couple closed after a member left/deleted
  perform t.as_user(c); insert into public.cycle_symptoms(user_id,day,symptoms) values(c,current_date,'{x}');
  perform t.as_user(d); perform t.ok(t.n('select 1 from public.cycle_symptoms')=0, 'partner cannot read symptoms');
  raise notice 'HARDENING TESTS PASSED';
end $$;

do $$
declare c uuid:='a0000000-0000-0000-0000-00000000000c'; e uuid:='a0000000-0000-0000-0000-00000000000e'; cp uuid;
begin
  perform t.as_admin(); select couple_id into cp from public.couple_members where user_id=c;
  perform t.fails('update public.profiles set tz=''junk'' where id='''||c||'''');
  perform t.as_user(c); insert into public.comfort_notes values(c,cp,'tea'); perform public.send_miss(cp);
  perform t.as_user(e); perform t.ok(t.n('select 1 from public.comfort_notes')=0, 'outsider cannot read comfort note');
  perform t.fails('select public.send_miss('''||cp||''')');
  raise notice 'V3 TESTS PASSED';
end $$;
