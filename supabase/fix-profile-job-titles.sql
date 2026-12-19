-- إصلاح مسميات تطبيق المعدات: بسام مدير النظام، ومحمد مفرح محمد درويش صاحب الشركة.
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor.
-- مهم: لا يغيّر role أو permissions؛ بسام يبقى owner بصلاحيات كاملة، والمسمى الوظيفي للعرض فقط.

alter table public.profiles
  add column if not exists job_title text not null default '';

-- إضافة قيد الطول مرة واحدة إن لم يكن موجودًا.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_job_title_length'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_job_title_length check (length(job_title) <= 100);
  end if;
end $$;

-- تحقق صارم قبل التحديث حتى لا يُضبط المسمى لشخص آخر أو يمر بصمت عند اختلاف الاسم.
do $$
declare
  bassam_count int;
  mohammed_count int;
begin
  select count(*) into bassam_count
  from public.profiles
  where role = 'owner' and trim(name) like 'بسام%';

  select count(*) into mohammed_count
  from public.profiles
  where role = 'owner' and trim(name) like 'محمد مفرح محمد درويش%';

  if bassam_count <> 1 then
    raise exception 'expected exactly one owner profile for Bassam, found %', bassam_count;
  end if;
  if mohammed_count <> 1 then
    raise exception 'expected exactly one owner profile for Mohammed Mufrih Mohammed Darwish, found %', mohammed_count;
  end if;
end $$;

update public.profiles
set job_title = 'مدير النظام'
where role = 'owner' and trim(name) like 'بسام%';

update public.profiles
set job_title = 'صاحب الشركة'
where role = 'owner' and trim(name) like 'محمد مفرح محمد درويش%';

-- تحديث get_state ليرجع job_title في me وقائمة users، مع بقاء منطق الصلاحيات كما هو.
create or replace function public.get_state()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  me public.profiles;
  can_money boolean;
  can_drivers boolean;
  result jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'no profile'; end if;
  can_money := me.role in ('owner','contractor') or 'report' = any(me.permissions) or 'owners' = any(me.permissions);
  can_drivers := me.role = 'owner' or 'drivers' = any(me.permissions);

  select jsonb_build_object(
    'me', jsonb_build_object('id',me.id,'name',me.name,'job_title',me.job_title,'role',me.role,'national_id',me.national_id,
      'permissions',to_jsonb(me.permissions),'site_id',me.site_id,'owner_id',me.owner_id),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'job_title',p.job_title,'role',p.role,
        'national_id', case when p.id=me.id then p.national_id else '******' || right(p.national_id,4) end,
        'permissions', case when me.role='owner' or p.id=me.id then to_jsonb(p.permissions) else '[]'::jsonb end,
        'site_id',p.site_id,'owner_id',p.owner_id) order by p.name)
      from public.profiles p
      where me.role='owner' or p.id=me.id or p.role in ('owner','supervisor')), '[]'::jsonb),
    'sites', coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.sites s), '[]'::jsonb),
    'owners', coalesce((select jsonb_agg(to_jsonb(o) order by o.name) from public.owners o
      where me.role <> 'contractor' or o.id = me.owner_id), '[]'::jsonb),
    'equipment', coalesce((select jsonb_agg(jsonb_build_object(
        'id',e.id,'owner_id',e.owner_id,'name',e.name,
        'daily_rate', case when can_money then e.daily_rate else 0 end) order by e.name)
      from public.equipment e
      where me.role <> 'contractor' or e.owner_id = me.owner_id), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(jsonb_build_object(
        'id',l.id,'equipment_id',l.equipment_id,'site_id',l.site_id,'work_date',l.work_date,
        'hours',l.hours,'idle_hours',l.idle_hours,'meter_start',l.meter_start,'meter_end',l.meter_end,
        'status',l.status,'notes',l.notes,'created_by',l.created_by,'is_late',l.is_late,
        'late_reason',l.late_reason,'approval_status',l.approval_status,
        'daily_rate', case when can_money then l.daily_rate else 0 end,
        'created_at',l.created_at) order by l.work_date desc)
      from public.logs l join public.equipment e on e.id=l.equipment_id
      where (me.role='owner')
         or (me.role='contractor' and e.owner_id=me.owner_id)
         or (me.role='supervisor' and (l.site_id=me.site_id or 'approvals'=any(me.permissions) or 'report'=any(me.permissions) or 'owners'=any(me.permissions)))), '[]'::jsonb),
    'vehicles', case when can_drivers or me.role='supervisor'
      then coalesce((select jsonb_agg(to_jsonb(v) order by v.name) from public.vehicles v),'[]'::jsonb)
      else '[]'::jsonb end,
    'drivers', case when can_drivers or me.role='supervisor'
      then coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'vehicle_id',d.vehicle_id,
        'salary', case when can_drivers then d.salary else 0 end) order by d.name) from public.drivers d),'[]'::jsonb)
      else '[]'::jsonb end,
    'driver_logs', case when can_drivers or me.role='supervisor'
      then coalesce((select jsonb_agg(to_jsonb(dl) order by dl.work_date desc) from public.driver_logs dl
        where can_drivers or dl.site_id=me.site_id),'[]'::jsonb)
      else '[]'::jsonb end,
    'violations', case when can_drivers
      then coalesce((select jsonb_agg(to_jsonb(v) order by v.work_date desc) from public.violations v),'[]'::jsonb)
      else '[]'::jsonb end,
    'audit', case when me.role='owner' or 'approvals'=any(me.permissions)
      then coalesce((select jsonb_agg(jsonb_build_object('id',a.id::text,'actor',a.actor,'action',a.action,'created_at',a.created_at)
        order by a.created_at desc) from (select * from public.audit order by created_at desc limit 100) a),'[]'::jsonb)
      else '[]'::jsonb end,
    'logo', (select logo from public.company_profile where id=1),
    'logo_dims', (select logo_dims from public.company_profile where id=1)
  ) into result;
  return result;
end $$;

revoke all on function public.get_state() from public, anon;
grant execute on function public.get_state() to authenticated;

-- تحقق بعد التشغيل: يجب أن يظهر بسام مدير النظام ومحمد صاحب الشركة، وكلاهما role=owner.
select name, job_title, role, permissions
from public.profiles
where role = 'owner'
  and (trim(name) like 'بسام%' or trim(name) like 'محمد مفرح محمد درويش%')
order by name;
