-- Apply after deploying the client that requests only the question columns.
revoke select on public.english_sentence_drills from authenticated;
grant select(year,number,reading,context,choices) on public.english_sentence_drills to authenticated;
