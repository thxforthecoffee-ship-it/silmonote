-- Standalone practice material. Never publish exam text or keys in the Pages bundle.
-- Load the authorised odd-form material separately. No student records are written.
create table public.english_sentence_drills (
  year smallint not null check (year between 1994 and 2100),
  number smallint not null check (number in (20,22,23,24,31,32,33,34)),
  reading text[] not null check (cardinality(reading) = 2 and array_ndims(reading) = 1),
  context text[] not null default '{}',
  choices text[] not null check (cardinality(choices) = 5 and array_ndims(choices) = 1),
  answer smallint not null check (answer between 1 and 5),
  explanation text not null check (btrim(explanation) <> ''),
  primary key (year, number),
  check (case when number between 31 and 34 then
      cardinality(context) between 2 and 3 and array_ndims(context) = 1
      and strpos(array_to_string(context, ' '), '____') > 0
    else cardinality(context) = 0 end)
);

alter table public.english_sentence_drills enable row level security;
alter table public.english_sentence_drills force row level security;
revoke all on public.english_sentence_drills from public, anon, authenticated;
grant select on public.english_sentence_drills to authenticated;
create policy approved_sentence_drills on public.english_sentence_drills
  for select to authenticated
  using ((select silmo_private.is_admin()) or (select silmo_private.is_approved_student()));
