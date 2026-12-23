-- Publish revisions without changing the material behind an earlier submission.
-- The existing (exam_code, year, number) key keeps the two editions independent.
alter table public.english_sentence_items
  drop constraint sentence_exam_code,
  add constraint sentence_exam_code check (
    (exam_code in ('csat','csat-creative','csat-creative-v2') and number in (20,21,22,23,24,31,32,33,34))
    or (exam_code ~ '^(g[12]-(0[3-9]|1[01])|g3-(06|09))-(practice|original|creative|creative-v2)$'
        and number between 20 and 24)
  );
