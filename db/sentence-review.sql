-- Apply after sentence-exams and sentence-chunks. The timed context is readable
-- by approved users. The full text and keywords travel with the grade only.
-- In passage, the integers 1 and 2 stand for the exact two reading sentences.
-- For blanks, focus identifies the diagnostic pair by one-based passage position.
alter table public.english_sentence_items
  add column clue_sentences jsonb check (clue_sentences is null or (
    number between 31 and 34 and clue_sentences ?& array['positions','extra']
    and jsonb_array_length(clue_sentences->'positions') = cardinality(context)
    and jsonb_array_length(clue_sentences->'extra') between 0 and 2
  )),
  add column review_data jsonb check (review_data is null or (
    review_data ?& array['passage','keywords']
    and (review_data->'passage') @> '[1,2]'::jsonb
    and jsonb_array_length(review_data->'keywords') between 2 and 3
    and (not (review_data ? 'focus') or jsonb_array_length(review_data->'focus') = 2)
  ));
grant select(clue_sentences) on public.english_sentence_items to authenticated;
revoke select(review_data) on public.english_sentence_items from anon, authenticated, public;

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
