-- One record per attempt, including retries, with an immutable choice. The
-- answer key is looked up on the server, never supplied by the browser.
create table public.english_sentence_attempts (
  id uuid primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  year smallint not null,
  number smallint not null,
  foreign key (year,number) references public.english_sentence_drills(year,number),
  created_at timestamptz not null default statement_timestamp(),
  choice smallint check (choice between 1 and 5),
  correct_answer smallint not null check (correct_answer between 1 and 5),
  reading_ms integer not null,
  context_ms integer,
  choice_ms integer not null check (choice_ms between 0 and 60000),
  reason_ms integer check (reason_ms >= 0),
  reason_text text check (length(reason_text) <= 2000),
  reason_png text check (octet_length(reason_png) <= 1000000),
  submitted_at timestamptz,
  check (case when number between 31 and 34
    then reading_ms between 0 and 120000 and context_ms is not null and context_ms between 0 and 120000
    else reading_ms between 0 and 60000 and context_ms is null end),
  check (choice is not null or choice_ms = 60000),
  check (case when submitted_at is null
    then reason_ms is null and reason_text is null and reason_png is null
    else reason_ms is not null and (reason_text is not null or reason_png is not null) end)
);
create index sentence_attempts_student_recent on public.english_sentence_attempts(student_id,created_at desc,id desc);
create index sentence_attempts_recent on public.english_sentence_attempts(created_at desc,id desc);
create index sentence_attempts_drill on public.english_sentence_attempts(year,number);

alter table public.english_sentence_attempts enable row level security;
alter table public.english_sentence_attempts force row level security;
revoke all on public.english_sentence_attempts from public, anon, authenticated;
grant select on public.english_sentence_attempts to authenticated;
create policy teacher_sentence_attempts on public.english_sentence_attempts
  for select to authenticated using ((select silmo_private.is_admin()));

-- Keep the privileged key lookup in the unexposed schema. The caller has
-- no direct writes, nor read access to another learner's submission.
create function silmo_private.record_sentence_attempt(
  p_id uuid, p_owner uuid, p_year integer, p_number integer, p_choice integer,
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
    from public.english_sentence_drills d where d.year=p_year and d.number=p_number;

  -- A teacher can demonstrate a question without creating a student record.
  if not teacher then
    insert into public.english_sentence_attempts
      (id,student_id,year,number,choice,correct_answer,reading_ms,context_ms,choice_ms)
    values (p_id,uid,p_year,p_number,p_choice,k,p_reading_ms,p_context_ms,p_choice_ms)
    on conflict (id) do nothing;
    select * into prior from public.english_sentence_attempts a
      where a.id=p_id and a.student_id=uid for update;
    if not found or
      row(prior.year,prior.number,prior.choice,prior.reading_ms,prior.context_ms,prior.choice_ms)
      is distinct from row(p_year,p_number,p_choice,p_reading_ms,p_context_ms,p_choice_ms) then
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

create function public.record_sentence_attempt(
  p_id uuid, p_owner uuid, p_year integer, p_number integer, p_choice integer,
  p_reading_ms integer, p_context_ms integer, p_choice_ms integer,
  p_reason_text text, p_reason_png text, p_reason_ms integer
) returns jsonb language sql security invoker set search_path = ''
as $body$
  select silmo_private.record_sentence_attempt(p_id,p_owner,p_year,p_number,p_choice,
     p_reading_ms,p_context_ms,p_choice_ms,p_reason_text,p_reason_png,p_reason_ms);
$body$;
revoke all on function silmo_private.record_sentence_attempt(uuid,uuid,integer,integer,integer,integer,integer,integer,text,text,integer) from public,anon,authenticated;
revoke all on function public.record_sentence_attempt(uuid,uuid,integer,integer,integer,integer,integer,integer,text,text,integer) from public,anon,authenticated;
grant execute on function silmo_private.record_sentence_attempt(uuid,uuid,integer,integer,integer,integer,integer,integer,text,text,integer) to authenticated;
grant execute on function public.record_sentence_attempt(uuid,uuid,integer,integer,integer,integer,integer,integer,text,text,integer) to authenticated;
