-- Weekly study workflow; new tables and private storage only.
-- Weekly publications are separate from teacher-private assignments and strategy evidence.
begin;
create table public.weekly_student_plans (
 student_id uuid not null references public.profiles(id),
 strategy_month date not null check (extract(day from strategy_month)=1),
 plan_text text not null check (char_length(btrim(plan_text)) between 1 and 3000),
 primary key(student_id,strategy_month)
);
create table public.weekly_student_tasks (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id),
 release_sunday date not null check (extract(dow from release_sunday)=0),
 strategy_month date not null check (strategy_month=date_trunc('month',release_sunday::timestamp)::date),
 title text not null check (char_length(btrim(title)) between 1 and 200),
 instruction text not null default '' check (char_length(instruction)<=1000),
 material_path text not null check (material_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$'),
 material_name text not null check (char_length(btrim(material_name)) between 1 and 200),
 unique(student_id,release_sunday),
 foreign key(student_id,strategy_month) references public.weekly_student_plans(student_id,strategy_month)
);
create index weekly_student_tasks_file on public.weekly_student_tasks(material_path);
create table public.weekly_zoom_requests (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null default auth.uid() references public.profiles(id),
 preferred_at text not null check (char_length(btrim(preferred_at)) between 1 and 200),
 message text not null default '' check (char_length(message)<=1000),
 status text not null default 'pending' check (status in ('pending','confirmed','closed')),
 created_at timestamptz not null default statement_timestamp()
);
create index weekly_zoom_requests_student_date on public.weekly_zoom_requests(student_id,created_at desc);
alter table public.weekly_student_plans enable row level security;
alter table public.weekly_student_tasks enable row level security;
alter table public.weekly_zoom_requests enable row level security;
alter table public.weekly_student_plans force row level security;
alter table public.weekly_student_tasks force row level security;
alter table public.weekly_zoom_requests force row level security;
revoke all on public.weekly_student_plans,public.weekly_student_tasks,public.weekly_zoom_requests from public,anon,authenticated;
grant select on public.weekly_student_plans,public.weekly_student_tasks,public.weekly_zoom_requests to authenticated;
grant insert(student_id,strategy_month,plan_text) on public.weekly_student_plans to authenticated;
grant update(plan_text) on public.weekly_student_plans to authenticated;
grant insert(student_id,release_sunday,strategy_month,title,instruction,material_path,material_name) on public.weekly_student_tasks to authenticated;
grant update(title,instruction,material_path,material_name) on public.weekly_student_tasks to authenticated;
grant insert(student_id,preferred_at,message) on public.weekly_zoom_requests to authenticated;
grant update(status) on public.weekly_zoom_requests to authenticated;

-- No visibility of future tasks, even if the student modifies the browser clock.
create policy weekly_tasks_read on public.weekly_student_tasks for select to authenticated
using ((select silmo_private.is_admin()) or (student_id=(select auth.uid()) and (select silmo_private.is_approved_student()) and release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date));
create policy weekly_tasks_insert on public.weekly_student_tasks for insert to authenticated
with check ((select silmo_private.is_admin()) and material_path like (select auth.uid())::text||'/%' and exists(select 1 from public.profiles p where p.id=student_id and p.is_approved));
create policy weekly_tasks_update on public.weekly_student_tasks for update to authenticated
using ((select silmo_private.is_admin()) and release_sunday > (statement_timestamp() at time zone 'Asia/Seoul')::date)
with check ((select silmo_private.is_admin()) and material_path like (select auth.uid())::text||'/%' and release_sunday > (statement_timestamp() at time zone 'Asia/Seoul')::date and exists(select 1 from public.profiles p where p.id=student_id and p.is_approved));
create policy weekly_plans_read on public.weekly_student_plans for select to authenticated
using ((select silmo_private.is_admin()) or (student_id=(select auth.uid()) and (select silmo_private.is_approved_student()) and exists(select 1 from public.weekly_student_tasks t where t.student_id=weekly_student_plans.student_id and t.strategy_month=weekly_student_plans.strategy_month and t.release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date)));
create policy weekly_plans_insert on public.weekly_student_plans for insert to authenticated
with check ((select silmo_private.is_admin()) and exists(select 1 from public.profiles p where p.id=student_id and p.is_approved));
-- Once a weekly assignment has been released, its monthly strategy stays immutable.
create policy weekly_plans_update on public.weekly_student_plans for update to authenticated
using ((select silmo_private.is_admin()) and not exists(select 1 from public.weekly_student_tasks t where t.student_id=weekly_student_plans.student_id and t.strategy_month=weekly_student_plans.strategy_month and t.release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date))
with check ((select silmo_private.is_admin()) and exists(select 1 from public.profiles p where p.id=student_id and p.is_approved) and not exists(select 1 from public.weekly_student_tasks t where t.student_id=weekly_student_plans.student_id and t.strategy_month=weekly_student_plans.strategy_month and t.release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date));
create policy weekly_zoom_read on public.weekly_zoom_requests for select to authenticated
using ((select silmo_private.is_admin()) or (student_id=(select auth.uid()) and (select silmo_private.is_approved_student())));
create policy weekly_zoom_insert on public.weekly_zoom_requests for insert to authenticated
with check (student_id=(select auth.uid()) and (select silmo_private.is_approved_student()) and status='pending');
create policy weekly_zoom_update on public.weekly_zoom_requests for update to authenticated
using ((select silmo_private.is_admin())) with check ((select silmo_private.is_admin()));


-- Optional independent textbook PDFs, visible only to their assigned student.
create table public.weekly_student_materials (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id),
 title text not null check (char_length(btrim(title)) between 1 and 200),
 release_date date not null,
 material_path text not null check (material_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf Upload once, reference the same object from each intended student's scheduled row.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('weekly-study-pdfs','weekly-study-pdfs',false,20971520,array['application/pdf']::text[]);
create policy weekly_pdf_upload on storage.objects for insert to authenticated
with check (bucket_id='weekly-study-pdfs' and (select silmo_private.is_admin()) and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$');
create policy weekly_pdf_read on storage.objects for select to authenticated
using (bucket_id='weekly-study-pdfs' and ((select silmo_private.is_admin()) or ((select silmo_private.is_approved_student()) and (exists(select 1 from public.weekly_student_tasks t where t.material_path=storage.objects.name and t.student_id=(select auth.uid()) and t.release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date) or exists(select 1 from public.weekly_student_materials m where m.material_path=storage.objects.name and m.student_id=(select auth.uid()) and m.release_date <= (statement_timestamp() at time zone 'Asia/Seoul')::date)))));
commit;
),
 material_name text not null check (char_length(btrim(material_name)) between 1 and 200),
 unique(student_id,material_path)
);
create index weekly_material_file on public.weekly_student_materials(material_path);
alter table public.weekly_student_materials enable row level security;
alter table public.weekly_student_materials force row level security;
revoke all on public.weekly_student_materials from public,anon,authenticated;
grant select on public.weekly_student_materials to authenticated;
grant insert(student_id,title,release_date,material_path,material_name) on public.weekly_student_materials to authenticated;
create policy weekly_material_read on public.weekly_student_materials for select to authenticated
using ((select silmo_private.is_admin()) or (student_id=(select auth.uid()) and (select silmo_private.is_approved_student()) and release_date <= (statement_timestamp() at time zone 'Asia/Seoul')::date));
create policy weekly_material_insert on public.weekly_student_materials for insert to authenticated
with check ((select silmo_private.is_admin()) and material_path like (select auth.uid())::text||'/%' and exists(select 1 from public.profiles p where p.id=student_id and p.is_approved));

-- Private PDFs. Upload once, reference the same object from each intended student's scheduled row.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('weekly-study-pdfs','weekly-study-pdfs',false,20971520,array['application/pdf']::text[]);
create policy weekly_pdf_upload on storage.objects for insert to authenticated
with check (bucket_id='weekly-study-pdfs' and (select silmo_private.is_admin()) and (storage.foldername(name))[1]=(select auth.uid())::text and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]pdf$');
create policy weekly_pdf_read on storage.objects for select to authenticated
using (bucket_id='weekly-study-pdfs' and ((select silmo_private.is_admin()) or ((select silmo_private.is_approved_student()) and exists(select 1 from public.weekly_student_tasks t where t.material_path=storage.objects.name and t.student_id=(select auth.uid()) and t.release_sunday <= (statement_timestamp() at time zone 'Asia/Seoul')::date))));
commit;
