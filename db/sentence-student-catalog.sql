-- Apply after sentence-editions. Archive previews remain available to teachers.
-- Keep the one-time cleanup of previous submissions out of schema migrations.
create or replace function silmo_private.student_sentence_item(code text, exam_year integer)
returns boolean language sql immutable security invoker set search_path = ''
as $visible$
  select coalesce(
    code like '%-creative-v2'
    or (code = 'csat' and exam_year >= 2027)
    or code in ('g3-06-original','g3-09-original'), false
  );
$visible$;
revoke all on function silmo_private.student_sentence_item(text,integer) from public, anon;
grant execute on function silmo_private.student_sentence_item(text,integer) to authenticated;

alter policy approved_sentence_drills on public.english_sentence_items
  to authenticated
  using (
    (select silmo_private.is_admin())
    or ((select silmo_private.is_approved_student())
        and silmo_private.student_sentence_item(exam_code,year))
  );

-- The definer also serves the old CSAT-only RPC. Enforce the same rule before
-- reading a question, saving an attempt, or returning any part of a review.
create or replace function silmo_private.record_sentence_item(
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
  review_json jsonb;
  prior public.english_sentence_attempts%rowtype;
  note text := nullif(btrim(p_reason_text), '');
  ink text := nullif(p_reason_png, '');
begin
  if uid is null or uid is distinct from p_owner or
     not (teacher or (silmo_private.is_approved_student() and
       silmo_private.student_sentence_item(p_exam_code,p_year))) then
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
  select d.answer,d.explanation,d.review_data into strict k,explanation_text,review_json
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
        'saved_text',prior.reason_text,'saved_png',prior.reason_png,'saved_ms',prior.reason_ms)
        || case when review_json is null then '{}'::jsonb else jsonb_build_object('review',review_json) end;
    end if;
  end if;
  if p_reason_ms is null then return jsonb_build_object('locked',true); end if;
  return jsonb_build_object('answer',k,'explanation',explanation_text)
    || case when review_json is null then '{}'::jsonb else jsonb_build_object('review',review_json) end;
end;
$body$;
