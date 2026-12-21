-- Phase 4: daily question bank, couple-local scheduling and private-until-complete answers.
-- Apply after Phase 2. All seeded prompts are original bilingual product content.

create table public.question_categories (
  id smallint primary key,
  code text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  title_fa text not null,
  title_en text not null,
  sort_order smallint not null default 0
);

create table public.daily_questions (
  id integer primary key,
  category_id smallint not null references public.question_categories(id),
  prompt_fa text not null check (char_length(prompt_fa) between 5 and 500),
  prompt_en text not null check (char_length(prompt_en) between 5 and 500),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index daily_questions_active_category
  on public.daily_questions(category_id,id) where active;

insert into public.question_categories(id,code,title_fa,title_en,sort_order) values
 (1,'connection','صمیمیت و ارتباط','Connection',1),
 (2,'memories','خاطره‌ها','Memories',2),
 (3,'future','آینده و رویاها','Future & dreams',3),
 (4,'appreciation','قدردانی','Appreciation',4),
 (5,'playfulness','سرگرمی و شناخت','Fun & discovery',5)
on conflict(id) do nothing;

insert into public.daily_questions(id,category_id,prompt_fa,prompt_en) values
 (1,1,'چه کاری از طرف من باعث می‌شود بیشتر احساس دوست‌داشته‌شدن کنی؟','What is one thing I do that makes you feel especially loved?'),
 (2,1,'وقتی روز سختی داری، دوست داری چطور کنارت باشم؟','When you have a hard day, how would you like me to support you?'),
 (3,1,'چه چیزی کمک می‌کند در گفت‌وگوها احساس امنیت و راحتی کنی؟','What helps you feel safe and comfortable in our conversations?'),
 (4,1,'چه موضوعی هست که دوست داری بیشتر درباره‌اش با هم حرف بزنیم؟','What is something you would like us to talk about more often?'),
 (5,2,'کدام خاطره مشترکمان را دوست داری دوباره تجربه کنیم؟','Which memory together would you love to experience again?'),
 (6,2,'اولین چیزی که از آشنایی‌مان یادت می‌آید چیست؟','What is the first thing you remember about how we met?'),
 (7,2,'کدام لحظه کوچک با من برایت معنای بزرگی دارد؟','Which small moment with me means a lot to you?'),
 (8,2,'اگر بتوانیم یک روز از گذشته را دوباره زندگی کنیم، کدام روز را انتخاب می‌کنی؟','If we could relive one day from our past, which day would you choose?'),
 (9,3,'دوست داری یک سال دیگر چه تجربه تازه‌ای را با هم داشته باشیم؟','What new experience would you like us to share a year from now?'),
 (10,3,'یک رویای شخصی داری که دوست داری من بیشتر درکش کنم؟','What personal dream would you like me to understand better?'),
 (11,3,'خانه ایده‌آل ما چه حس‌وحالی دارد؟','What would our ideal home feel like?'),
 (12,3,'چه سنت کوچکی دوست داری از همین امسال برای رابطه‌مان بسازیم؟','What small tradition would you like us to start this year?'),
 (13,4,'امروز بابت کدام ویژگی من قدردانی؟','Which quality of mine are you grateful for today?'),
 (14,4,'آخرین باری که به من افتخار کردی چه زمانی بود؟','When was the last time you felt proud of me?'),
 (15,4,'چه کاری که شاید ساده به نظر برسد، برای تو ارزش زیادی دارد؟','What seemingly small thing means a lot to you?'),
 (16,4,'دوست داری بابت چه چیزی بیشتر از تو تشکر کنم؟','What would you like me to thank you for more often?'),
 (17,5,'اگر امشب یک قرار دونفره بی‌هزینه داشته باشیم، چه برنامه‌ای می‌چینی؟','If we planned a no-cost date tonight, what would you choose?'),
 (18,5,'اگر می‌توانستی یک مهارت را با هم یاد بگیریم، چه چیزی بود؟','If we could learn one skill together, what would it be?'),
 (19,5,'کدام عادت بامزه من همیشه لبخند روی لبت می‌آورد؟','Which funny habit of mine always makes you smile?'),
 (20,5,'اگر رابطه‌مان یک فیلم بود، اسمش چه می‌شد؟','If our relationship were a movie, what would its title be?'),
 (21,1,'وقتی اختلاف نظر داریم، چه چیزی کمک می‌کند بهتر همدیگر را بشنویم؟','When we disagree, what helps us listen to each other better?'),
 (22,1,'چه مرزی برایت مهم است که همیشه به آن احترام بگذارم؟','What boundary is important to you that I should always respect?'),
 (23,2,'کدام آهنگ یا مکان تو را یاد یکی از لحظه‌های ما می‌اندازد؟','Which song or place reminds you of a moment we shared?'),
 (24,3,'دوست داری سفر بعدی‌مان چه جور سفری باشد؟','What kind of trip would you like our next one to be?'),
 (25,4,'چه زمانی کنار من بیشتر احساس می‌کنی خود واقعی‌ات هستی؟','When do you feel most able to be your authentic self with me?'),
 (26,5,'اگر امروز می‌توانستیم هر چیزی سفارش دهیم و با هم درست کنیم، چه بود؟','If we could make anything together today, what would it be?'),
 (27,1,'چه نوع توجهی در روزهای شلوغ به تو حس نزدیکی می‌دهد؟','What kind of attention helps you feel close on busy days?'),
 (28,2,'چه جزئیاتی از رابطه‌مان هست که امیدوارى هیچ‌وقت فراموش نکنیم؟','What detail about our relationship do you hope we never forget?'),
 (29,3,'یک هدف مشترک کوچک و واقع‌بینانه برای ماه آینده چیست؟','What is one small, realistic goal we could share next month?'),
 (30,4,'در چه زمینه‌ای فکر می‌کنی در کنار هم رشد کرده‌ایم؟','In what way do you think we have grown together?')
on conflict(id) do nothing;

alter table public.couples
  add column if not exists question_timezone text not null default 'UTC',
  add column if not exists question_delivery_time time not null default time '09:00',
  add column if not exists questions_enabled boolean not null default true;

-- Existing couples inherit the timezone of the earliest active member.
update public.couples c
set question_timezone = coalesce((
  select p.tz from public.couple_members m
  join public.profiles p on p.id=m.user_id
  where m.couple_id=c.id and m.left_at is null
  order by m.joined_at,m.user_id limit 1
),'UTC')
where c.question_timezone='UTC';

alter table public.question_log
  add column if not exists scheduled_at timestamptz,
  add column if not exists created_at timestamptz not null default now();

-- All historic question IDs are retained. The seeded bank deliberately includes ID 1.
alter table public.question_log
  add constraint question_log_question_fk
  foreign key(question_id) references public.daily_questions(id);

create index question_log_day on public.question_log(day desc);
create index answers_question_day on public.answers(couple_id,day,created_at);

alter table public.question_categories enable row level security;
alter table public.daily_questions enable row level security;
create policy question_categories_read on public.question_categories
  for select to authenticated using (true);
create policy daily_questions_read on public.daily_questions
  for select to authenticated using (active);
revoke all on public.question_categories,public.daily_questions from anon,authenticated;
grant select on public.question_categories,public.daily_questions to authenticated;

-- New couples inherit the creator's profile timezone instead of silently defaulting to UTC.
create or replace function public.create_couple(p_user uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare c uuid; tz text;
begin
  if exists(select 1 from public.couple_members where user_id=p_user and left_at is null) then
    raise exception 'already_in_couple';
  end if;
  select p.tz into tz from public.profiles p where p.id=p_user;
  if tz is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=tz) then
    tz:='UTC';
  end if;
  insert into public.couples(question_timezone) values(tz) returning id into c;
  insert into public.couple_members(couple_id,user_id) values(c,p_user);
  return c;
end
$$;

-- Include the prompt/category with each caller-owned daily answer in data exports.
create or replace function public.export_my_data()
returns jsonb
language sql
stable
security invoker
set search_path=''
as $$
  select jsonb_build_object(
    'schema_version',3,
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
      from public.answers a where a.user_id=(select auth.uid())),
    'daily_answers',(select coalesce(jsonb_agg(jsonb_build_object(
      'day',a.day,'question_id',l.question_id,'category',cat.code,
      'prompt_fa',q.prompt_fa,'prompt_en',q.prompt_en,
      'answer',a.body,'created_at',a.created_at
    ) order by a.day desc),'[]'::jsonb)
      from public.answers a
      join public.question_log l on l.couple_id=a.couple_id and l.day=a.day
      join public.daily_questions q on q.id=l.question_id
      join public.question_categories cat on cat.id=q.category_id
      where a.user_id=(select auth.uid()))
  )
$$;

-- Tighten the legacy answer visibility helper for couples that separate and later
-- invite a different partner: only both CURRENT active members completing is enough.
create or replace function public.has_answer_for_day(p_couple uuid,p_day date)
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select exists(
    select 1 from public.answers mine
    where mine.couple_id=p_couple and mine.day=p_day
      and mine.user_id=(select auth.uid())
  )
  and (
    select count(*) from public.answers a
    join public.couple_members m
      on m.couple_id=a.couple_id and m.user_id=a.user_id and m.left_at is null
    where a.couple_id=p_couple and a.day=p_day
  )=2
$$;

drop policy a_sel on public.answers;
create policy a_sel on public.answers for select using (
  user_id=(select auth.uid())
  or (
    public.is_active_member(couple_id)
    and public.has_answer_for_day(couple_id,day)
    and exists(select 1 from public.couple_members active_member
      where active_member.couple_id=answers.couple_id
        and active_member.user_id=answers.user_id
        and active_member.left_at is null)
  )
);

-- The question day is a date in the couple's explicitly configured IANA timezone.
create or replace function public.ensure_daily_question(p_couple uuid,p_now timestamptz default now())
returns date
language plpgsql
security definer
set search_path=''
as $$
declare tz text; local_day date; chosen integer;
begin
  select question_timezone into tz from public.couples where id=p_couple;
  if tz is null then raise exception 'couple_not_found'; end if;
  if not exists(select 1 from public.couple_members
    where couple_id=p_couple and left_at is null) then raise exception 'not_active_couple'; end if;
  local_day := (p_now at time zone tz)::date;
  select id into chosen from public.daily_questions
    where active
    order by hashtextextended(p_couple::text||':'||local_day::text||':'||id::text,0),id
    limit 1;
  if chosen is null then raise exception 'question_bank_empty'; end if;
  insert into public.question_log(couple_id,day,question_id,scheduled_at)
    values(p_couple,local_day,chosen,p_now)
    on conflict(couple_id,day) do nothing;
  return local_day;
end
$$;

create or replace function public.set_question_preferences(
  p_timezone text,p_delivery_time time,p_enabled boolean
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare c uuid;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if p_timezone is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone) then
    raise exception 'invalid_timezone';
  end if;
  if p_delivery_time is null or p_delivery_time < time '00:00' or p_delivery_time >= time '24:00' then
    raise exception 'invalid_delivery_time';
  end if;
  select couple_id into c from public.couple_members
    where user_id=(select auth.uid()) and left_at is null;
  if c is null then raise exception 'not_member'; end if;
  update public.couples set question_timezone=p_timezone,
    question_delivery_time=p_delivery_time,questions_enabled=coalesce(p_enabled,true)
  where id=c;
end
$$;

create or replace function public.get_daily_question()
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  c uuid; partner uuid; tz text; delivery time; enabled boolean; d date;
  q record; mine jsonb; theirs jsonb; answer_count integer;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  select m.couple_id into c from public.couple_members m
    where m.user_id=(select auth.uid()) and m.left_at is null;
  if c is null then return null; end if;
  select question_timezone,question_delivery_time,questions_enabled
    into tz,delivery,enabled from public.couples where id=c;
  select user_id into partner from public.couple_members
    where couple_id=c and left_at is null and user_id<>(select auth.uid());
  if partner is null then
    return jsonb_build_object('enabled',enabled,'timezone',tz,'delivery_time',delivery,
      'local_day',(now() at time zone tz)::date,'waiting_for_partner',true);
  end if;
  d := public.ensure_daily_question(c,now());
  select l.question_id,b.category_id,cat.code category_code,cat.title_fa category_fa,
    cat.title_en category_en,b.prompt_fa,b.prompt_en
    into q
    from public.question_log l join public.daily_questions b on b.id=l.question_id
    join public.question_categories cat on cat.id=b.category_id
    where l.couple_id=c and l.day=d;
  select to_jsonb(a) into mine from public.answers a
    where a.couple_id=c and a.day=d and a.user_id=(select auth.uid());
  select count(*) into answer_count from public.answers a
    where a.couple_id=c and a.day=d and a.user_id in (
      select user_id from public.couple_members where couple_id=c and left_at is null
    );
  if answer_count=2 then
    select to_jsonb(a) into theirs from public.answers a
      where a.couple_id=c and a.day=d and a.user_id=partner;
  end if;
  return jsonb_build_object(
    'enabled',enabled,'timezone',tz,'delivery_time',delivery,'local_day',d,
    'question',jsonb_build_object('id',q.question_id,'category_code',q.category_code,
      'category_fa',q.category_fa,'category_en',q.category_en,
      'prompt_fa',q.prompt_fa,'prompt_en',q.prompt_en),
    'my_answer',mine,'partner_answer',theirs,
    'answered_by_me',mine is not null,'answered_by_partner',answer_count=2,
    'completed',answer_count=2
  );
end
$$;

create or replace function public.submit_daily_answer(p_body text)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare c uuid; d date; qid integer;
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'invalid_answer';
  end if;
  select couple_id into c from public.couple_members
    where user_id=(select auth.uid()) and left_at is null;
  if c is null then raise exception 'not_member'; end if;
  perform 1 from public.couples where id=c for update;
  if (select count(*) from public.couple_members where couple_id=c and left_at is null)<>2 then
    raise exception 'partner_required';
  end if;
  if not (select questions_enabled from public.couples where id=c) then
    raise exception 'questions_disabled';
  end if;
  d := public.ensure_daily_question(c,now());
  select question_id into qid from public.question_log where couple_id=c and day=d;
  begin
    insert into public.answers(couple_id,day,user_id,body)
      values(c,d,(select auth.uid()),btrim(p_body));
  exception when unique_violation then
    raise exception 'already_answered';
  end;
  return public.get_daily_question();
end
$$;

-- Scheduler queues one deduplicated outbox item per active partner once the
-- couple-local delivery time has arrived. Phase 5 will own actual Telegram delivery.
create or replace function public.enqueue_due_daily_questions(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare c record; d date; qid integer; member record; queued integer:=0;
begin
  for c in
    select cp.id,cp.question_timezone,cp.question_delivery_time
    from public.couples cp
    where cp.questions_enabled
      and (p_now at time zone cp.question_timezone)::time >= cp.question_delivery_time
      and (select count(*) from public.couple_members cm
        where cm.couple_id=cp.id and cm.left_at is null)=2
    order by cp.id
  loop
    d := public.ensure_daily_question(c.id,p_now);
    select question_id into qid from public.question_log where couple_id=c.id and day=d;
    for member in select cm.user_id from public.couple_members cm
      where cm.couple_id=c.id and cm.left_at is null
        and not exists(select 1 from public.answers a
          where a.couple_id=c.id and a.day=d and a.user_id=cm.user_id)
      order by cm.user_id
    loop
      insert into public.notifications_outbox(user_id,kind,payload,dedupe_key)
      values(member.user_id,'daily_question',
        jsonb_build_object('couple_id',c.id,'day',d,'question_id',qid,'timezone',c.question_timezone),
        'daily-question:'||c.id::text||':'||d::text||':'||member.user_id::text)
      on conflict(dedupe_key) do nothing;
      if found then queued:=queued+1; end if;
    end loop;
  end loop;
  return queued;
end
$$;

revoke all on function public.ensure_daily_question(uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.set_question_preferences(text,time,boolean) from public,anon;
revoke all on function public.get_daily_question() from public,anon;
revoke all on function public.submit_daily_answer(text) from public,anon;
revoke all on function public.enqueue_due_daily_questions(timestamptz) from public,anon,authenticated;
grant execute on function public.set_question_preferences(text,time,boolean) to authenticated;
grant execute on function public.get_daily_question() to authenticated;
grant execute on function public.submit_daily_answer(text) to authenticated;
grant execute on function public.enqueue_due_daily_questions(timestamptz) to service_role;
