-- Success Kids Centre LMS: full quiz workflow + receipt metadata hardening
-- Run after 001_initial_schema.sql and 002_payment_workflows.sql.

alter table public.quizzes
  add column if not exists duration_minutes integer not null default 30 check (duration_minutes between 1 and 240),
  add column if not exists passing_score numeric(5,2) not null default 50 check (passing_score between 0 and 100),
  add column if not exists max_attempts integer not null default 2 check (max_attempts between 1 and 20),
  add column if not exists available_from timestamptz,
  add column if not exists available_until timestamptz;

alter table public.quiz_questions add column if not exists question_order integer not null default 1;

alter table public.quiz_attempts
  add column if not exists attempt_number integer not null default 1,
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists time_taken_seconds integer,
  add column if not exists total_marks numeric(8,2),
  add column if not exists percentage numeric(5,2),
  add column if not exists passed boolean;

create index if not exists idx_quizzes_course_published on public.quizzes(course_id, is_published);
create index if not exists idx_quiz_attempts_student_quiz on public.quiz_attempts(student_id, quiz_id, submitted_at desc);

-- Students must never be able to read correct answers or write their own scores.
drop policy if exists questions_read_via_quiz on public.quiz_questions;
drop policy if exists quiz_attempts_insert_owner on public.quiz_attempts;
drop policy if exists quiz_attempts_admin_manage on public.quiz_attempts;
create policy quiz_attempts_admin_manage on public.quiz_attempts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Safe quiz fetch: returns question content and choices, never the answer key.
create or replace function public.get_student_quiz(target_quiz uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare result jsonb;
begin
  if (select auth.uid()) is null then raise exception 'Please sign in'; end if;
  if not exists (
    select 1 from public.quizzes q
    where q.id = target_quiz and q.is_published
      and public.student_has_course(q.course_id)
      and (q.available_from is null or q.available_from <= now())
      and (q.available_until is null or q.available_until >= now())
  ) then raise exception 'Quiz is unavailable or you are not enrolled in this course'; end if;

  select jsonb_build_object(
    'id', q.id, 'course_id', q.course_id, 'title', q.title,
    'description', q.description, 'duration_minutes', q.duration_minutes,
    'passing_score', q.passing_score, 'max_attempts', q.max_attempts,
    'total_marks', coalesce(sum(qq.marks),0),
    'questions', coalesce(jsonb_agg(
      jsonb_build_object('id',qq.id,'question_text',qq.question_text,
        'question_type',qq.question_type,'options',qq.options,'marks',qq.marks)
      order by qq.id
    ) filter (where qq.id is not null), '[]'::jsonb)
  ) into result
  from public.quizzes q
  left join public.quiz_questions qq on qq.quiz_id=q.id
  where q.id=target_quiz
  group by q.id;
  return result;
end;
$$;
revoke all on function public.get_student_quiz(uuid) from public, anon;
grant execute on function public.get_student_quiz(uuid) to authenticated;

-- Server-side grading; clients submit answers only, never a score.
create or replace function public.submit_student_quiz(target_quiz uuid, submitted_answers jsonb, elapsed_seconds integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid;
  v_quiz public.quizzes%rowtype;
  v_total numeric(8,2) := 0;
  v_score numeric(8,2) := 0;
  v_pct numeric(5,2) := 0;
  v_attempt integer;
  v_attempt_id uuid;
  v_correct jsonb := '[]'::jsonb;
  q record;
  submitted text;
  is_correct boolean;
begin
  if (select auth.uid()) is null then raise exception 'Please sign in'; end if;
  if jsonb_typeof(coalesce(submitted_answers,'{}'::jsonb)) <> 'object' then raise exception 'Invalid answer format'; end if;
  select s.id into v_student from public.students s join public.profiles p on p.id=s.profile_id
    where s.profile_id=(select auth.uid()) and p.account_status='active';
  if v_student is null then raise exception 'Active student profile not found'; end if;
  select * into v_quiz from public.quizzes q where q.id=target_quiz and q.is_published
    and public.student_has_course(q.course_id)
    and (q.available_from is null or q.available_from <= now())
    and (q.available_until is null or q.available_until >= now());
  if not found then raise exception 'Quiz is unavailable or you are not enrolled'; end if;

  select count(*) + 1 into v_attempt from public.quiz_attempts a
    where a.quiz_id=target_quiz and a.student_id=v_student;
  if v_attempt > v_quiz.max_attempts then raise exception 'Maximum attempts reached'; end if;
  if elapsed_seconds is not null and elapsed_seconds > v_quiz.duration_minutes * 60 + 30 then
    raise exception 'Quiz time limit exceeded';
  end if;

  for q in select id, question_type, correct_answer, marks from public.quiz_questions where quiz_id=target_quiz loop
    v_total := v_total + q.marks;
    submitted := coalesce(submitted_answers ->> q.id::text, '');
    if q.question_type='multiple_choice' then
      is_correct := lower(trim(submitted)) = lower(trim(coalesce(q.correct_answer,'')));
    else
      is_correct := lower(regexp_replace(trim(submitted), '\s+', ' ', 'g')) =
                    lower(regexp_replace(trim(coalesce(q.correct_answer,'')), '\s+', ' ', 'g'));
    end if;
    if is_correct then v_score := v_score + q.marks; end if;
    v_correct := v_correct || jsonb_build_array(jsonb_build_object('question_id',q.id,'correct',is_correct,'marks_awarded',case when is_correct then q.marks else 0 end));
  end loop;
  if v_total=0 then raise exception 'This quiz has no questions'; end if;
  v_pct := round((v_score / v_total) * 100, 2);
  insert into public.quiz_attempts(quiz_id,student_id,answers,score,submitted_at,attempt_number,started_at,time_taken_seconds,total_marks,percentage,passed)
  values(target_quiz,v_student,submitted_answers,v_score,now(),v_attempt,now()-make_interval(secs=>greatest(coalesce(elapsed_seconds,0),0)),greatest(coalesce(elapsed_seconds,0),0),v_total,v_pct,v_pct>=v_quiz.passing_score)
  returning id into v_attempt_id;
  return jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_attempt,'score',v_score,'total_marks',v_total,'percentage',v_pct,'passed',v_pct>=v_quiz.passing_score,'question_results',v_correct);
end;
$$;
revoke all on function public.submit_student_quiz(uuid,jsonb,integer) from public, anon;
grant execute on function public.submit_student_quiz(uuid,jsonb,integer) to authenticated;

-- Admin-only question answer key access. Student quiz content must be read via get_student_quiz().
create policy quiz_questions_admin_read on public.quiz_questions for select to authenticated using (public.is_admin());

-- Receipt records are generated only by approve_payment(). Prevent client-side creation/modification.
drop policy if exists receipts_admin_manage on public.receipts;
create policy receipts_admin_read on public.receipts for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.payments p join public.students s on s.id=p.student_id
    where p.id=payment_id and s.profile_id=(select auth.uid())
  )
);

-- Server-timed quiz sessions: prevents a browser from resetting or extending the timer.
create table if not exists public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  attempt_number integer not null,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  submitted_at timestamptz,
  status text not null default 'started' check(status in ('started','submitted','expired'))
);
alter table public.quiz_sessions enable row level security;
create policy quiz_sessions_admin_read on public.quiz_sessions for select to authenticated using(public.is_admin());

create or replace function public.start_student_quiz(target_quiz uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_student uuid; v_quiz public.quizzes%rowtype; v_attempt integer; v_result jsonb; v_session uuid; v_started timestamptz;
begin
 if (select auth.uid()) is null then raise exception 'Please sign in'; end if;
 select s.id into v_student from public.students s join public.profiles p on p.id=s.profile_id where s.profile_id=(select auth.uid()) and p.account_status='active';
 if v_student is null then raise exception 'Active student profile not found'; end if;
 select * into v_quiz from public.quizzes q where q.id=target_quiz and q.is_published and public.student_has_course(q.course_id)
  and (q.available_from is null or q.available_from<=now()) and (q.available_until is null or q.available_until>=now()) for update;
 if not found then raise exception 'Quiz is unavailable or you are not enrolled'; end if;
 -- Resume an unexpired attempt after a browser refresh; the original server timer is preserved.
 select s.id,s.started_at,s.attempt_number into v_session,v_started,v_attempt from public.quiz_sessions s
  where s.quiz_id=target_quiz and s.student_id=v_student and s.status='started' and s.expires_at>now()
  order by s.started_at desc limit 1;
 if v_session is null then
   select count(*)+1 into v_attempt from public.quiz_sessions s where s.quiz_id=target_quiz and s.student_id=v_student;
   if v_attempt>v_quiz.max_attempts then raise exception 'Maximum attempts reached'; end if;
   insert into public.quiz_sessions(quiz_id,student_id,attempt_number,expires_at)
   values(target_quiz,v_student,v_attempt,now()+make_interval(mins=>v_quiz.duration_minutes)) returning id,started_at into v_session,v_started;
 end if;
 select jsonb_build_object('id',q.id,'course_id',q.course_id,'title',q.title,'description',q.description,
   'duration_minutes',q.duration_minutes,'passing_score',q.passing_score,'max_attempts',q.max_attempts,
   'total_marks',coalesce(sum(qq.marks),0),
   'questions',coalesce(jsonb_agg(jsonb_build_object('id',qq.id,'question_text',qq.question_text,'question_type',qq.question_type,'options',qq.options,'marks',qq.marks) order by qq.question_order,qq.id) filter(where qq.id is not null),'[]'::jsonb),
   'session_id',v_session,'started_at',v_started) into v_result
 from public.quizzes q left join public.quiz_questions qq on qq.quiz_id=q.id where q.id=target_quiz group by q.id;
 return v_result;
end; $$;
revoke all on function public.start_student_quiz(uuid) from public,anon;
grant execute on function public.start_student_quiz(uuid) to authenticated;

create or replace function public.submit_student_quiz(target_session uuid, submitted_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_session public.quiz_sessions%rowtype; v_quiz public.quizzes%rowtype; v_total numeric(8,2):=0; v_score numeric(8,2):=0; v_pct numeric(5,2):=0; v_correct jsonb:='[]'::jsonb; v_attempt_id uuid; q record; submitted text; is_correct boolean; v_elapsed integer;
begin
 if (select auth.uid()) is null then raise exception 'Please sign in'; end if;
 if jsonb_typeof(coalesce(submitted_answers,'{}'::jsonb))<>'object' then raise exception 'Invalid answer format'; end if;
 select * into v_session from public.quiz_sessions s where s.id=target_session and s.student_id in(select st.id from public.students st where st.profile_id=(select auth.uid())) for update;
 if not found or v_session.status<>'started' then raise exception 'Quiz session is invalid or already submitted'; end if;
 if now()>v_session.expires_at+interval '10 seconds' then update public.quiz_sessions set status='expired' where id=target_session; raise exception 'Quiz time limit exceeded. Your attempt has expired'; end if;
 select * into v_quiz from public.quizzes where id=v_session.quiz_id;
 v_elapsed:=greatest(0,floor(extract(epoch from (now()-v_session.started_at)))::integer);
 for q in select id,question_type,correct_answer,marks from public.quiz_questions where quiz_id=v_session.quiz_id loop
  v_total:=v_total+q.marks; submitted:=coalesce(submitted_answers->>q.id::text,'');
  if q.question_type='multiple_choice' then is_correct:=lower(trim(submitted))=lower(trim(coalesce(q.correct_answer,'')));
  else is_correct:=lower(regexp_replace(trim(submitted),'\s+',' ','g'))=lower(regexp_replace(trim(coalesce(q.correct_answer,'')),'\s+',' ','g')); end if;
  if is_correct then v_score:=v_score+q.marks; end if;
  v_correct:=v_correct||jsonb_build_array(jsonb_build_object('question_id',q.id,'correct',is_correct,'marks_awarded',case when is_correct then q.marks else 0 end));
 end loop;
 if v_total=0 then raise exception 'This quiz has no questions'; end if;
 v_pct:=round((v_score/v_total)*100,2);
 insert into public.quiz_attempts(quiz_id,student_id,answers,score,submitted_at,attempt_number,started_at,time_taken_seconds,total_marks,percentage,passed)
 values(v_session.quiz_id,v_session.student_id,submitted_answers,v_score,now(),v_session.attempt_number,v_session.started_at,v_elapsed,v_total,v_pct,v_pct>=v_quiz.passing_score) returning id into v_attempt_id;
 update public.quiz_sessions set status='submitted',submitted_at=now() where id=target_session;
 return jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_session.attempt_number,'score',v_score,'total_marks',v_total,'percentage',v_pct,'passed',v_pct>=v_quiz.passing_score,'question_results',v_correct);
end; $$;
revoke all on function public.submit_student_quiz(uuid,jsonb) from public,anon;
grant execute on function public.submit_student_quiz(uuid,jsonb) to authenticated;

-- Remove the earlier client-timed submission endpoint; only server-timed sessions remain.
drop function if exists public.submit_student_quiz(uuid,jsonb,integer);
