-- A year and question number alone cannot distinguish students' exam sessions.
-- Existing questions, submissions, times, evidence and feedback retain their IDs.
-- Use the administration year for school and mock exams, academic year for CSAT.
alter table public.english_sentence_drills rename to english_sentence_items;
alter table public.english_sentence_items
  add column exam_code text not null default 'csat',
  add column paper_url text,
  add constraint sentence_exam_code check (
    exam_code = 'csat' or (
      number between 22 and 24 and
      exam_code ~ '^(g[12]-(0[3-9]|1[01])|g3-(06|09))-(practice|original)$'
    )
  );
alter table public.english_sentence_attempts
  add column exam_code text not null default 'csat',
  drop constraint english_sentence_attempts_year_number_fkey;
alter table public.english_sentence_items drop constraint english_sentence_drills_pkey,
  add primary key (exam_code,year,number);
alter table public.english_sentence_attempts add constraint sentence_attempt_item_fk
  foreign key (exam_code,year,number) references public.english_sentence_items(exam_code,year,number);
create index sentence_attempts_by_exam on public.english_sentence_attempts(exam_code,year,number);
drop index public.sentence_attempts_drill;

-- Table RLS and column permissions survive the rename. Answer keys stay private.
grant select (exam_code,paper_url) on public.english_sentence_items to authenticated;
grant select (exam_code) on public.english_sentence_attempts to authenticated;

-- Cached versions only know the CSAT year and number. Keep them scoped to CSAT.
create view public.english_sentence_drills with (security_invoker=true) as
  select year,number,reading,context,choices from public.english_sentence_items where exam_code = 'csat';
revoke all on public.english_sentence_drills from public, anon, authenticated;
grant select (year,number,reading,context,choices) on public.english_sentence_drills to authenticated;

create function silmo_private.record_sentence_item(
  p_id uuid, p_owner uuid, p_exam_code text, p_year integer, p_number integer, p_choice integer,
  p_reading_ms integer, p_context_ms integer, p_choice_ms integer,
  p_reason_text text, p_reason_png text, p_reason_ms integer
) returns jsonb language plpgsql security definer set search_path = ''
as $body$
declare
  uid uuid := auth.uid();
  teacher boolean := silmo_private.is_admin();
  k smallint;
  explanation_text text;
  prior public.english_sentence_attempts%rowtype;
  note text := nullif(btrim(p_reason_text), '');
  ink text := nullif(p_reason_png, '');
begin
  if uid is null or uid is distinct from p_owner or
     not (teacher or silmo_private.is_approved_student()) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if note is not null and note !~ '[^[:space:]]' then note := null; end if;
  if p_reason_ms is not null then
    if p_reason_ms < 0 or (note is null and ink is null) or length(note) > 2000 then
      raise exception 'A written reason is required';
    end if;
    if ink is not null and (octet_length(ink) > 1000000 or length(ink) < 80
        or ink !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$') then
      raise exception 'Invalid handwriting image';
    end if;
  end if;
  select d.answer,d.explanation into strict k,explanation_text
    from public.english_sentence_items d
    where d.exam_code=p_exam_code and d.year=p_year and d.number=p_number;

  -- A teacher can demonstrate a question without creating a student record.
  if not teacher then
    insert into public.english_sentence_attempts
      (id,student_id,exam_code,year,number,choice,correct_answer,reading_ms,context_ms,choice_ms)
    values (p_id,uid,p_exam_code,p_year,p_number,p_choice,k,p_reading_ms,p_context_ms,p_choice_ms)
    on conflict (id) do nothing;
    select * into prior from public.english_sentence_attempts a
      where a.id=p_id and a.student_id=uid for update;
    if not found or
      row(prior.exam_code,prior.year,prior.number,prior.choice,prior.reading_ms,prior.context_ms,prior.choice_ms)
      is distinct from row(p_exam_code,p_year,p_number,p_choice,p_reading_ms,p_context_ms,p_choice_ms) then
      raise exception 'Attempt mismatch' using errcode = '42501';
    end if;
    k := prior.correct_answer;
    if p_reason_ms is not null and prior.submitted_at is null then
      update public.english_sentence_attempts
        set reason_text=note,reason_png=ink,reason_ms=p_reason_ms,submitted_at=statement_timestamp()
        where id=p_id and student_id=uid;
    elsif p_reason_ms is not null and prior.submitted_at is not null then
      -- A lost response can be retried, but cannot replace the original evidence.
      return jsonb_build_object('answer',k,'explanation',explanation_text,
        'saved_text',prior.reason_text,'saved_png',prior.reason_png,'saved_ms',prior.reason_ms);
    end if;
  end if;
  if p_reason_ms is null then return jsonb_build_object('locked',true); end if;
  return jsonb_build_object('answer',k,'explanation',explanation_text);
end;
$body$;

create function public.record_sentence_item(
  p_id uuid, p_owner uuid, p_exam_code text, p_year integer, p_number integer, p_choice integer,
  p_reading_ms integer, p_context_ms integer, p_choice_ms integer,
  p_reason_text text, p_reason_png text, p_reason_ms integer
) returns jsonb language sql security invoker set search_path = ''
as $body$
  select silmo_private.record_sentence_item(p_id,p_owner,p_exam_code,p_year,p_number,p_choice,
     p_reading_ms,p_context_ms,p_choice_ms,p_reason_text,p_reason_png,p_reason_ms);
$body$;
revoke all on function silmo_private.record_sentence_item(uuid,uuid,text,integer,integer,integer,integer,integer,integer,text,text,integer) from public,anon,authenticated;
revoke all on function public.record_sentence_item(uuid,uuid,text,integer,integer,integer,integer,integer,integer,text,text,integer) from public,anon,authenticated;
grant execute on function silmo_private.record_sentence_item(uuid,uuid,text,integer,integer,integer,integer,integer,integer,text,text,integer) to authenticated;
grant execute on function public.record_sentence_item(uuid,uuid,text,integer,integer,integer,integer,integer,integer,text,text,integer) to authenticated;

-- Maintain the old public RPC signature without a second grading implementation.
create or replace function silmo_private.record_sentence_attempt(
  p_id uuid, p_owner uuid, p_year integer, p_number integer, p_choice integer,
  p_reading_ms integer, p_context_ms integer, p_choice_ms integer,
  p_reason_text text, p_reason_png text, p_reason_ms integer
) returns jsonb language sql security invoker set search_path = ''
as $body$
  select silmo_private.record_sentence_item(p_id,p_owner,'csat',p_year,p_number,p_choice,
     p_reading_ms,p_context_ms,p_choice_ms,p_reason_text,p_reason_png,p_reason_ms);
$body$;
