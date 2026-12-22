-- A comment belongs to a completed attempt, not just a question or a student.
-- The existing teacher SELECT policy stays in place. All browser writes
-- other than the teacher's feedback text are still prohibited.
alter table public.english_sentence_attempts
  add column teacher_feedback text,
  add column feedback_at timestamptz,
  add column feedback_version integer not null default 0,
  add constraint sentence_feedback_state check (
    (teacher_feedback is null and feedback_at is null and feedback_version = 0)
    or (submitted_at is not null and teacher_feedback is not null and
        char_length(teacher_feedback) between 1 and 2000 and
        teacher_feedback ~ '[^[:space:]]' and feedback_at is not null and feedback_version > 0)
  );

create function silmo_private.stamp_sentence_feedback()
returns trigger language plpgsql security invoker set search_path = ''
as $body$
begin
  new.teacher_feedback := btrim(new.teacher_feedback);
  new.feedback_at := statement_timestamp();
  new.feedback_version := old.feedback_version + 1;
  return new;
end;
$body$;
revoke all on function silmo_private.stamp_sentence_feedback() from public, anon, authenticated;
create trigger stamp_sentence_feedback before update of teacher_feedback
  on public.english_sentence_attempts for each row
  execute function silmo_private.stamp_sentence_feedback();

create policy own_submitted_sentence_attempts on public.english_sentence_attempts
  for select to authenticated using (
    student_id = (select auth.uid()) and submitted_at is not null
    and (select silmo_private.is_approved_student())
  );

grant update(teacher_feedback) on public.english_sentence_attempts to authenticated;
create policy edit_sentence_feedback on public.english_sentence_attempts
  for update to authenticated
  using ((select silmo_private.is_admin()) and submitted_at is not null)
  with check ((select silmo_private.is_admin()) and submitted_at is not null);

create index sentence_feedback_by_student
  on public.english_sentence_attempts(student_id, feedback_at desc, id desc)
  where feedback_at is not null and submitted_at is not null;
