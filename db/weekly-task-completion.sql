alter table public.weekly_student_tasks add column if not exists completed boolean not null default false;
grant update (completed) on public.weekly_student_tasks to authenticated;
