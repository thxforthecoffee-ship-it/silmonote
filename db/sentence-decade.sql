-- Apply after sentence-review. Old materials remain addressable by their original
-- composite key so a submission always refers to the question the student saw.
alter table public.english_sentence_items
  drop constraint english_sentence_drills_number_check,
  drop constraint english_sentence_drills_reading_check,
  drop constraint english_sentence_drills_choices_check,
  drop constraint english_sentence_drills_check,
  drop constraint sentence_exam_code,
  drop constraint english_sentence_items_chunks_check,
  add column paper_guide jsonb,
  add constraint sentence_exam_code check (
    (exam_code in ('csat','csat-creative') and number in (20,21,22,23,24,31,32,33,34))
    or (exam_code ~ '^(g[12]-(0[3-9]|1[01])|g3-(06|09))-(practice|original|creative)$'
        and number between 20 and 24)
  ),
  add constraint sentence_chunks check (chunks is null or (
    jsonb_typeof(chunks) = 'array' and jsonb_array_length(chunks) = 2 and (
      (jsonb_typeof(chunks->0) = 'array' and jsonb_typeof(chunks->1) = 'array') or
      (jsonb_typeof(chunks->0) = 'string' and jsonb_typeof(chunks->1) = 'string')
    )
  )),
  add constraint sentence_content check (
    case when paper_guide is null then
      cardinality(reading) = 2 and array_ndims(reading) = 1
      and cardinality(choices) = 5 and array_ndims(choices) = 1
      and case when number between 31 and 34 then
        cardinality(context) between 2 and 3 and array_ndims(context) = 1
        and strpos(array_to_string(context, ' '), '____') > 0
      else cardinality(context) = 0 end
    else (
      exam_code = 'csat' and year = 2027
      and cardinality(reading) = 0 and cardinality(context) = 0 and cardinality(choices) = 0
      and paper_url like 'https://cdn2.kice.re.kr/%'
      and jsonb_typeof(paper_guide) = 'object'
      and paper_guide ?& array['page','focus','total','signature','gap']
      and jsonb_array_length(paper_guide->'focus') = 2
      and (paper_guide->>'page')::int between 1 and 8
      and (paper_guide->>'signature') ~ '^[0-9]+-[0-9]+$'
      and (paper_guide->>'total')::int >= 2
      and case when number >= 31 then
        (paper_guide->>'gap')::int between 1 and (paper_guide->>'total')::int
        and paper_guide ?& array['ask','hint']
      else (paper_guide->>'gap')::int=0 end
    ) is true end
  );
grant select(paper_guide) on public.english_sentence_items to authenticated;

-- Do not expose empty arrays to the old year/number-only reader.
create or replace view public.english_sentence_drills with (security_invoker=true) as
  select year,number,reading,context,choices from public.english_sentence_items
  where exam_code='csat' and paper_guide is null;
