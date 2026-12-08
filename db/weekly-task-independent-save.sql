-- Allow independent weekly assignment save, including after the start of the current week.
alter table public.weekly_student_tasks drop constraint weekly_student_tasks_student_id_strategy_month_fkey;
alter table public.weekly_student_tasks alter column material_path drop not null, alter column material_name drop not null;
alter table public.weekly_student_tasks add constraint weekly_task_pdf_pair check ((material_path is null) = (material_name is null));
alter policy weekly_tasks_insert on public.weekly_student_tasks with check ((select silmo_private.is_admin()) and (material_path is null or material_path like (select auth.uid())::text||'/%') and exists(select 1 from public.profiles p where p.id=weekly_student_tasks.student_id and p.is_approved));
alter policy weekly_tasks_update on public.weekly_student_tasks using ((select silmo_private.is_admin())) with check ((select silmo_private.is_admin()) and (material_path is null or material_path like (select auth.uid())::text||'/%') and exists(select 1 from public.profiles p where p.id=weekly_student_tasks.student_id and p.is_approved));
