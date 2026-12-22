-- Optional phrase glosses for the first, timed reading stage. Check role and
-- alignment in the client as well so malformed data cannot block a lesson.
alter table public.english_sentence_items add column chunks jsonb
  check (chunks is null or (
    jsonb_typeof(chunks) = 'array' and jsonb_array_length(chunks) = 2
    and jsonb_typeof(chunks->0) = 'array' and jsonb_typeof(chunks->1) = 'array'
  ));
grant select(chunks) on public.english_sentence_items to authenticated;
