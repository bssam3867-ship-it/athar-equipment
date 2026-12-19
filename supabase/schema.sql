-- تطبيق المعدات المنفصل — Supabase schema
-- شغّل هذا الملف مرة واحدة في SQL Editor لمشروع جديد خاص بالمعدات.
-- لا توجد سياسات وصول مباشر للجداول: الواجهة تستخدم RPCs تتحقق من الدور والصلاحية والموقع وصاحب المعدات.

create extension if not exists pgcrypto;

create table if not exists public.sites (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.owners (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  separate boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  job_title text not null default '' check (length(job_title) <= 100),
  role text not null check (role in ('owner','supervisor','accountant','contractor')),
  national_id text not null unique check (national_id ~ '^[12][0-9]{9}$'),
  permissions text[] not null default '{}',
  can_manage_permissions boolean not null default false,
  site_id text references public.sites(id) on delete set null,
  owner_id text references public.owners(id) on delete set null,
  created_at timestamptz not null default now(),
  check (role <> 'supervisor' or site_id is not null),
  check (role <> 'contractor' or owner_id is not null)
);

alter table public.profiles add column if not exists job_title text not null default '';
alter table public.profiles add column if not exists can_manage_permissions boolean not null default false;
-- إدارة الصلاحيات لمدير النظام وصاحب الشركة فقط، وليست لكل حساب owner.
-- المسمى الوظيفي للعرض فقط؛ الصلاحيات تبقى من role/permissions.

create table if not exists public.equipment (
  id text primary key,
  owner_id text not null references public.owners(id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  daily_rate numeric not null check (daily_rate > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.logs (
  id text primary key,
  equipment_id text not null references public.equipment(id) on delete restrict,
  site_id text not null references public.sites(id) on delete restrict,
  work_date date not null check (work_date <= current_date),
  hours numeric not null check (hours > 0 and hours <= 24),
  idle_hours numeric not null default 0 check (idle_hours >= 0 and idle_hours <= 24),
  meter_start numeric,
  meter_end numeric,
  status text not null default 'work' check (status in ('work','idle','breakdown','maintenance','rain')),
  notes text not null default '',
  created_by uuid not null references public.profiles(id) on delete restrict,
  is_late boolean not null default false,
  late_reason text not null default '',
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  requires_dual_approval boolean not null default false,
  monitor_approved_by uuid references public.profiles(id) on delete restrict,
  monitor_approved_at timestamptz,
  supervisor_approved_by uuid references public.profiles(id) on delete restrict,
  supervisor_approved_at timestamptz,
  daily_rate numeric not null check (daily_rate > 0),
  created_at timestamptz not null default now(),
  check (not is_late or length(trim(late_reason)) > 0)
);

alter table public.logs add column if not exists requires_dual_approval boolean not null default false;
alter table public.logs add column if not exists monitor_approved_by uuid references public.profiles(id) on delete restrict;
alter table public.logs add column if not exists monitor_approved_at timestamptz;
alter table public.logs add column if not exists supervisor_approved_by uuid references public.profiles(id) on delete restrict;
alter table public.logs add column if not exists supervisor_approved_at timestamptz;
alter table public.logs add column if not exists pending_edit jsonb;
alter table public.logs add column if not exists edit_requested_by uuid references public.profiles(id) on delete restrict;
alter table public.logs add column if not exists edit_requested_at timestamptz;
-- أي يومية معلّقة سجلها صاحب معدة/مقاول قبل هذا التحديث تخضع للاعتماد المزدوج.
update public.logs l set requires_dual_approval=true
from public.profiles p where p.id=l.created_by and p.role='contractor' and l.approval_status='pending';
-- AUTO_APPROVE_PENDING: اعتماد المعلّقة الحالية من صاحب الشركة/مدير النظام/مهندس موقع/مراقب.
update public.logs l set approval_status='approved', requires_dual_approval=false
from public.profiles p
where p.id=l.created_by and l.approval_status='pending' and p.role <> 'contractor'
  and (p.role='owner' or trim(coalesce(p.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب'));

create table if not exists public.vehicles (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  plate text not null default '',
  type text not null default 'vehicle' check (type in ('vehicle','equipment')),
  created_at timestamptz not null default now()
);

create table if not exists public.drivers (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  vehicle_id text references public.vehicles(id) on delete set null,
  salary numeric not null default 0 check (salary >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.driver_logs (
  id text primary key,
  driver_id text not null references public.drivers(id) on delete restrict,
  vehicle_id text references public.vehicles(id) on delete set null,
  site_id text not null references public.sites(id) on delete restrict,
  work_date date not null check (work_date <= current_date),
  trips numeric not null default 0 check (trips >= 0),
  hours numeric not null default 0 check (hours >= 0 and hours <= 24),
  notes text not null default '',
  created_by uuid not null references public.profiles(id) on delete restrict,
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  check (trips > 0 or hours > 0)
);

create table if not exists public.violations (
  id text primary key,
  driver_id text not null references public.drivers(id) on delete restrict,
  vehicle_id text references public.vehicles(id) on delete set null,
  work_date date not null,
  type text not null default 'other',
  amount numeric not null check (amount > 0),
  driver_fault boolean not null default true,
  notes text not null default '',
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.audit (
  id bigint generated always as identity primary key,
  actor text not null,
  actor_id uuid,
  action text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.company_profile (
  id int primary key check (id = 1),
  logo text,
  logo_dims jsonb
);
insert into public.company_profile(id) values (1) on conflict (id) do nothing;

-- بيانات بداية من تقرير بسام (قابلة للتعديل من التطبيق). لا يوميات وهمية.
insert into public.sites(id,name) values
  ('site-aziziyah','العزيزية'),
  ('site-king-fahd','حي الملك فهد')
on conflict (id) do nothing;

insert into public.owners(id,name,separate) values
  ('own-abu-asad','أبو أسد',false),
  ('own-ahmed-mansour','أحمد منصور',false),
  ('own-crane-abu-badr','كرين أبو بدر',false),
  ('own-abu-saeed','أبو سعيد',true),
  ('own-company','الشركة',true),
  ('own-fares','فارس الإنجاز',true)
on conflict (id) do nothing;

insert into public.equipment(id,owner_id,name,daily_rate) values
  ('eq-abu-asad-boom','own-abu-asad','بوكلين',750),
  ('eq-abu-asad-jcb','own-abu-asad','رافعة JCB',650),
  ('eq-ahmed-jcb','own-ahmed-mansour','JCB أحمد منصور',550),
  ('eq-crane-25','own-crane-abu-badr','كرين 25 طن',450)
on conflict (id) do nothing;
-- ملحوظة: سعر كرين أبو بدر 450 افتراض سابق بانتظار تأكيد بسام، عدّله من التطبيق عند الحاجة.

alter table public.sites enable row level security;
alter table public.owners enable row level security;
alter table public.profiles enable row level security;
alter table public.equipment enable row level security;
alter table public.logs enable row level security;
alter table public.vehicles enable row level security;
alter table public.drivers enable row level security;
alter table public.driver_logs enable row level security;
alter table public.violations enable row level security;
alter table public.audit enable row level security;
alter table public.company_profile enable row level security;
-- لا policies مباشرة عمدًا: anon/authenticated لا يقرأون الجداول مباشرة.

create or replace function public.my_profile()
returns public.profiles
language sql stable security definer set search_path = public
as $$ select * from public.profiles where id = auth.uid() $$;

create or replace function public.has_perm(p text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (role = 'owner' or ((p = 'statement' and role in ('accountant','contractor')) or (p = 'logs' and role = 'contractor')) or p = any(permissions))
  )
$$;

create or replace function public.get_state()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  me public.profiles;
  can_money boolean;
  can_drivers boolean;
  can_owners boolean; can_logs boolean; can_report boolean; can_statement boolean; can_approvals boolean; can_equipment_data boolean;
  result jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'no profile'; end if;
  can_owners := me.role='owner' or 'owners'=any(me.permissions);
  can_logs := me.role in ('owner','contractor') or 'logs'=any(me.permissions);
  can_report := me.role='owner' or 'report'=any(me.permissions);
  can_statement := me.role in ('owner','accountant','contractor') or 'statement'=any(me.permissions);
  can_approvals := me.role='owner' or 'approvals'=any(me.permissions);
  can_drivers := me.role='owner' or 'drivers'=any(me.permissions);
  can_equipment_data := can_owners or can_logs or can_report or can_statement or can_approvals;
  can_money := can_owners or can_report or can_statement or can_drivers;

  select jsonb_build_object(
    'me', jsonb_build_object('id',me.id,'name',me.name,'job_title',me.job_title,'role',me.role,'national_id',me.national_id,
      'permissions',to_jsonb(me.permissions),'can_manage_permissions',me.can_manage_permissions,'site_id',me.site_id,'owner_id',me.owner_id),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'job_title',p.job_title,'role',p.role,
        'national_id', case when p.id=me.id then p.national_id else '******' || right(p.national_id,4) end,
        'permissions', case when me.can_manage_permissions or p.id=me.id then to_jsonb(p.permissions) else '[]'::jsonb end,
        'can_manage_permissions', case when me.can_manage_permissions or p.id=me.id then p.can_manage_permissions else false end,
        'site_id',p.site_id,'owner_id',p.owner_id) order by p.name)
      from public.profiles p
      where me.role='owner' or p.id=me.id or ((can_logs or can_report or can_statement or can_approvals or can_drivers) and p.role in ('owner','supervisor','accountant')) or (can_approvals and p.role='contractor')), '[]'::jsonb),
    'sites', case when can_equipment_data or can_drivers then coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.sites s), '[]'::jsonb) else '[]'::jsonb end,
    'owners', coalesce((select jsonb_agg(to_jsonb(o) order by o.name) from public.owners o
      where can_equipment_data and (me.role <> 'contractor' or o.id = me.owner_id)), '[]'::jsonb),
    'equipment', coalesce((select jsonb_agg(jsonb_build_object(
        'id',e.id,'owner_id',e.owner_id,'name',e.name,
        'daily_rate', case when can_money then e.daily_rate else 0 end) order by e.name)
      from public.equipment e
      where can_equipment_data and (me.role <> 'contractor' or e.owner_id = me.owner_id)), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(jsonb_build_object(
        'id',l.id,'equipment_id',l.equipment_id,'site_id',l.site_id,'work_date',l.work_date,
        'hours',l.hours,'idle_hours',l.idle_hours,'meter_start',l.meter_start,'meter_end',l.meter_end,
        'status',l.status,'notes',l.notes,'created_by',l.created_by,'is_late',l.is_late,
        'late_reason',l.late_reason,'approval_status',l.approval_status,'requires_dual_approval',l.requires_dual_approval,'monitor_approved_by',l.monitor_approved_by,'monitor_approved_at',l.monitor_approved_at,'supervisor_approved_by',l.supervisor_approved_by,'supervisor_approved_at',l.supervisor_approved_at,
        'pending_edit',l.pending_edit,'edit_requested_by',l.edit_requested_by,'edit_requested_at',l.edit_requested_at,
        'daily_rate', case when can_money then l.daily_rate else 0 end,
        'created_at',l.created_at) order by l.work_date desc)
      from public.logs l join public.equipment e on e.id=l.equipment_id
      where (me.role='owner')
         or (me.role='contractor' and e.owner_id=me.owner_id and (can_logs or (can_statement and l.approval_status='approved') or (can_report and l.approval_status='approved')))
         or (me.role<>'contractor' and (
              (can_logs and (me.role<>'supervisor' or l.site_id=me.site_id))
              or (can_approvals and l.approval_status='pending')
              or ((can_report or can_owners or can_statement) and l.approval_status='approved')
            ))), '[]'::jsonb),
    'vehicles', case when can_drivers
      then coalesce((select jsonb_agg(to_jsonb(v) order by v.name) from public.vehicles v),'[]'::jsonb)
      else '[]'::jsonb end,
    'drivers', case when can_drivers
      then coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'vehicle_id',d.vehicle_id,
        'salary', case when can_drivers then d.salary else 0 end) order by d.name) from public.drivers d),'[]'::jsonb)
      else '[]'::jsonb end,
    'driver_logs', case when can_drivers or can_approvals
      then coalesce((select jsonb_agg(to_jsonb(dl) order by dl.work_date desc) from public.driver_logs dl
        where can_drivers or (can_approvals and dl.approval_status='pending')),'[]'::jsonb)
      else '[]'::jsonb end,
    'violations', case when can_drivers
      then coalesce((select jsonb_agg(to_jsonb(v) order by v.work_date desc) from public.violations v),'[]'::jsonb)
      else '[]'::jsonb end,
    'audit', case when can_approvals
      then coalesce((select jsonb_agg(jsonb_build_object('id',a.id::text,'actor',a.actor,'actor_id',a.actor_id,'action',a.action,'created_at',a.created_at)
        order by a.created_at desc) from (select * from public.audit order by created_at desc limit 100) a),'[]'::jsonb)
      else '[]'::jsonb end,
    'logo', (select logo from public.company_profile where id=1),
    'logo_dims', (select logo_dims from public.company_profile where id=1)
  ) into result;
  return result;
end $$;

create or replace function public.set_logo(p_logo text, p_dims jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id=auth.uid();
  if me.role <> 'owner' then raise exception 'forbidden'; end if;
  if p_logo is not null and (length(p_logo) > 1200000 or p_logo !~ '^data:image/(png|jpeg);base64,') then
    raise exception 'invalid logo';
  end if;
  update public.company_profile set logo=p_logo, logo_dims=p_dims where id=1;
  insert into public.audit(actor,actor_id,action) values (me.name,me.id, case when p_logo is null then 'إزالة شعار الشركة' else 'رفع شعار الشركة' end);
end $$;

create or replace function public.apply_changes(p_changes jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles;
  item jsonb;
  del_id text;
  existing public.logs;
  existing_dl public.driver_logs;
begin
  select * into me from public.profiles where id=auth.uid();
  if me.id is null then raise exception 'no profile'; end if;

  -- منح/سحب الصلاحيات لمدير النظام وصاحب الشركة فقط (can_manage_permissions)
  for item in select * from jsonb_array_elements(coalesce(p_changes->'permissions','[]'::jsonb)) loop
    if not me.can_manage_permissions then raise exception 'forbidden permissions'; end if;
    update public.profiles set permissions = case when role='accountant' then
      (select array_agg(distinct x) from (
        select x from jsonb_array_elements_text(item->'permissions') x
         where x in ('owners','logs','report','statement','drivers','approvals')
        union all select 'statement') granted)
      else coalesce(
      (select array_agg(x) from jsonb_array_elements_text(item->'permissions') x
       where x in ('owners','logs','report','statement','drivers','approvals')), '{}') end
    where id=(item->>'id')::uuid and role <> 'owner';
    insert into public.audit(actor,actor_id,action) values (me.name,me.id,'تحديث صلاحيات حساب');
  end loop;

  -- المسمى الوظيفي للعرض فقط، يعدّله صاحب الشركة/مدير النظام؛ الصلاحيات من role/permissions
  for item in select * from jsonb_array_elements(coalesce(p_changes->'job_titles','[]'::jsonb)) loop
    if me.role <> 'owner' then raise exception 'forbidden job titles'; end if;
    update public.profiles set job_title = left(trim(coalesce(item->>'job_title','')),100)
    where id=(item->>'id')::uuid;
    insert into public.audit(actor,actor_id,action) values (me.name,me.id,'تعديل مسمى حساب');
  end loop;

  -- كيانات يديرها صاحب الشركة فقط
  if p_changes ? 'sites' or p_changes ? 'owners' or p_changes ? 'equipment'
     or p_changes ? 'vehicles' or p_changes ? 'drivers' or p_changes ? 'violations' then
    if me.role <> 'owner' and not ('drivers'=any(me.permissions) and not (p_changes ? 'sites' or p_changes ? 'owners' or p_changes ? 'equipment')) then
      raise exception 'forbidden';
    end if;
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{sites,upserts}','[]'::jsonb)) loop
    insert into public.sites(id,name) values(item->>'id',trim(item->>'name'))
    on conflict(id) do update set name=excluded.name;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{sites,deletes}','[]'::jsonb)) loop
    delete from public.sites where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{owners,upserts}','[]'::jsonb)) loop
    insert into public.owners(id,name,separate) values(item->>'id',trim(item->>'name'),coalesce((item->>'separate')::boolean,false))
    on conflict(id) do update set name=excluded.name,separate=excluded.separate;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{owners,deletes}','[]'::jsonb)) loop
    delete from public.owners where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{equipment,upserts}','[]'::jsonb)) loop
    insert into public.equipment(id,owner_id,name,daily_rate)
    values(item->>'id',item->>'owner_id',trim(item->>'name'),(item->>'daily_rate')::numeric)
    on conflict(id) do update set owner_id=excluded.owner_id,name=excluded.name,daily_rate=excluded.daily_rate;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{equipment,deletes}','[]'::jsonb)) loop
    delete from public.equipment where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{vehicles,upserts}','[]'::jsonb)) loop
    insert into public.vehicles(id,name,plate,type)
    values(item->>'id',trim(item->>'name'),coalesce(item->>'plate',''),coalesce(item->>'type','vehicle'))
    on conflict(id) do update set name=excluded.name,plate=excluded.plate,type=excluded.type;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{vehicles,deletes}','[]'::jsonb)) loop
    delete from public.vehicles where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{drivers,upserts}','[]'::jsonb)) loop
    insert into public.drivers(id,name,vehicle_id,salary)
    values(item->>'id',trim(item->>'name'),nullif(item->>'vehicle_id',''),coalesce((item->>'salary')::numeric,0))
    on conflict(id) do update set name=excluded.name,vehicle_id=excluded.vehicle_id,salary=excluded.salary;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{drivers,deletes}','[]'::jsonb)) loop
    delete from public.drivers where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{violations,upserts}','[]'::jsonb)) loop
    insert into public.violations(id,driver_id,vehicle_id,work_date,type,amount,driver_fault,notes,created_by)
    values(item->>'id',item->>'driver_id',nullif(item->>'vehicle_id',''),(item->>'work_date')::date,
      coalesce(item->>'type','other'),(item->>'amount')::numeric,coalesce((item->>'driver_fault')::boolean,true),
      coalesce(item->>'notes',''),me.id)
    on conflict(id) do update set driver_id=excluded.driver_id,vehicle_id=excluded.vehicle_id,
      work_date=excluded.work_date,type=excluded.type,amount=excluded.amount,
      driver_fault=excluded.driver_fault,notes=excluded.notes;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{violations,deletes}','[]'::jsonb)) loop
    delete from public.violations where id=del_id;
  end loop;

  -- يوميات المعدات: التسجيل من مراقب موقعه فقط، والاعتماد من المالك أو صاحب صلاحية الاعتمادات غير المسجّل
  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{logs,upserts}','[]'::jsonb)) loop
    select * into existing from public.logs where id=item->>'id';
    if existing.id is null then
      if me.role not in ('owner','contractor') and not (me.role='supervisor' and 'logs'=any(me.permissions)) then raise exception 'logs permission required'; end if;
      if me.role='supervisor' and item->>'site_id' <> me.site_id then raise exception 'supervisor site only'; end if;
      if me.role in ('owner','contractor') and not exists(select 1 from public.sites where id=item->>'site_id') then raise exception 'site not found'; end if;
      if me.role='contractor' and not exists(select 1 from public.equipment e where e.id=item->>'equipment_id' and e.owner_id=me.owner_id) then raise exception 'contractor own equipment only'; end if;
      insert into public.logs(id,equipment_id,site_id,work_date,hours,idle_hours,meter_start,meter_end,
        status,notes,created_by,is_late,late_reason,approval_status,requires_dual_approval,daily_rate)
      select item->>'id',e.id,case when me.role='supervisor' then me.site_id else item->>'site_id' end,(item->>'work_date')::date,(item->>'hours')::numeric,
        coalesce((item->>'idle_hours')::numeric,0),
        nullif(item->>'meter_start','')::numeric,nullif(item->>'meter_end','')::numeric,
        coalesce(item->>'status','work'),coalesce(item->>'notes',''),me.id,
        (item->>'work_date')::date < current_date,
        case when (item->>'work_date')::date < current_date then coalesce(item->>'late_reason','') else '' end,
        case when me.role <> 'contractor' and (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب')) then 'approved' else 'pending' end,me.role='contractor',e.daily_rate
      from public.equipment e where e.id=item->>'equipment_id';
      if not found then raise exception 'equipment not found'; end if;
      insert into public.audit(actor,actor_id,action)
      values(me.name,me.id,'تسجيل يومية معدة' || case when (item->>'work_date')::date<current_date then ' منسية — سبب التأخير: '||coalesce(item->>'late_reason','') else '' end);
    else
      -- طلب تعديل يومية: لا يطبق إلا بعد موافقة صاحب الشركة أو مدير النظام، ويظهر له قبل/بعد.
      if existing.pending_edit is not null and item ? 'pending_edit'
         and coalesce(item->'pending_edit','null'::jsonb) = 'null'::jsonb then
        if (item->>'equipment_id') is distinct from existing.equipment_id
           or (item->>'site_id') is distinct from existing.site_id
           or (item->>'work_date')::date is distinct from existing.work_date
           or (item->>'hours')::numeric is distinct from existing.hours
           or coalesce((item->>'idle_hours')::numeric,0) is distinct from existing.idle_hours
           or nullif(item->>'meter_start','')::numeric is distinct from existing.meter_start
           or nullif(item->>'meter_end','')::numeric is distinct from existing.meter_end
           or coalesce(item->>'status','work') is distinct from existing.status
           or coalesce(item->>'notes','') is distinct from existing.notes then
          -- موافقة: صاحب الشركة أو مدير النظام فقط، والسيرفر يطبق القيم المطلوبة المخزنة نفسها
          if not (me.role='owner' and me.can_manage_permissions) then
            raise exception 'edit approval: company owner/system administrator only';
          end if;
          declare creator public.profiles; pend jsonb := existing.pending_edit; eq_name text; old_eq_name text;
          begin
            select * into creator from public.profiles where id=existing.created_by;
            select name into eq_name from public.equipment where id=pend->>'equipment_id';
            if eq_name is null then raise exception 'equipment not found'; end if;
            select name into old_eq_name from public.equipment where id=existing.equipment_id;
            update public.logs set
              equipment_id=pend->>'equipment_id', site_id=pend->>'site_id',
              work_date=(pend->>'work_date')::date, hours=(pend->>'hours')::numeric,
              idle_hours=coalesce((pend->>'idle_hours')::numeric,0),
              meter_start=nullif(pend->>'meter_start','')::numeric,
              meter_end=nullif(pend->>'meter_end','')::numeric,
              status=coalesce(pend->>'status','work'), notes=coalesce(pend->>'notes',''),
              is_late=(pend->>'work_date')::date < current_date,
              late_reason=case when (pend->>'work_date')::date < current_date then coalesce(pend->>'late_reason','') else '' end,
              daily_rate=case when pend->>'equipment_id' is distinct from existing.equipment_id
                then (select daily_rate from public.equipment where id=pend->>'equipment_id') else existing.daily_rate end,
              approval_status=case
                when creator.role='contractor' then 'pending'
                when creator.role='owner' or trim(coalesce(creator.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب') then 'approved'
                else 'pending' end,
              requires_dual_approval=(creator.role='contractor'),
              monitor_approved_by=null, monitor_approved_at=null,
              supervisor_approved_by=null, supervisor_approved_at=null,
              pending_edit=null, edit_requested_by=null, edit_requested_at=null
            where id=existing.id;
            insert into public.audit(actor,actor_id,action) values(me.name,me.id,
              'موافقة صاحب الشركة/مدير النظام على تعديل يومية — قبل: '||coalesce(old_eq_name,existing.equipment_id)||' · '||existing.site_id||' · '||existing.work_date||' · '||existing.hours||' ساعة · '||existing.status
              ||' — بعد: '||eq_name||' · '||(pend->>'site_id')||' · '||(pend->>'work_date')||' · '||(pend->>'hours')||' ساعة · '||coalesce(pend->>'status','work'));
          end;
        else
          -- رفض: صاحب الشركة أو مدير النظام فقط (أو إلغاء من طالب التعديل نفسه)
          if not ((me.role='owner' and me.can_manage_permissions)
                  or existing.edit_requested_by = me.id) then
            raise exception 'edit rejection: company owner/system administrator only';
          end if;
          insert into public.audit(actor,actor_id,action) values(me.name,me.id,
            case when existing.edit_requested_by = me.id and me.role <> 'owner'
              then 'إلغاء طلب تعديل يومية معدة' else 'رفض صاحب الشركة/مدير النظام طلب تعديل يومية معدة' end
            ||' — المطلوب: '||coalesce(existing.pending_edit->>'equipment_id','')||' · '||coalesce(existing.pending_edit->>'work_date','')||' · '||coalesce(existing.pending_edit->>'hours','')||' ساعة');
          update public.logs set pending_edit=null, edit_requested_by=null, edit_requested_at=null where id=existing.id;
        end if;
      elsif item ? 'pending_edit' and coalesce(item->'pending_edit','null'::jsonb) <> 'null'::jsonb
         and (item->'pending_edit') is distinct from existing.pending_edit then
        -- إرسال طلب تعديل: اليومية نفسها لا تتغير، والطلب ينتظر موافقة مدير النظام
        if (item->>'equipment_id') is distinct from existing.equipment_id
           or (item->>'site_id') is distinct from existing.site_id
           or (item->>'work_date')::date is distinct from existing.work_date
           or (item->>'hours')::numeric is distinct from existing.hours then
          raise exception 'edit request must not change the log';
        end if;
        if not (me.role='owner' and me.can_manage_permissions) then
          raise exception 'direct log edit: company owner/system administrator only';
        end if;
        if me.role='supervisor' and (existing.site_id <> me.site_id or item->'pending_edit'->>'site_id' <> me.site_id) then
          raise exception 'supervisor site only';
        end if;
        if not exists(select 1 from public.equipment where id=item->'pending_edit'->>'equipment_id') then raise exception 'equipment not found'; end if;
        if not exists(select 1 from public.sites where id=item->'pending_edit'->>'site_id') then raise exception 'site not found'; end if;
        if (item->'pending_edit'->>'work_date')::date > current_date then raise exception 'future date'; end if;
        if (item->'pending_edit'->>'work_date')::date < current_date and length(trim(coalesce(item->'pending_edit'->>'late_reason',''))) = 0 then
          raise exception 'late reason required';
        end if;
        update public.logs set pending_edit=item->'pending_edit', edit_requested_by=me.id, edit_requested_at=now()
        where id=existing.id;
        insert into public.audit(actor,actor_id,action) values(me.name,me.id,
          'طلب تعديل يومية معدة بانتظار موافقة صاحب الشركة/مدير النظام — قبل: '||existing.equipment_id||' · '||existing.site_id||' · '||existing.work_date||' · '||existing.hours||' ساعة · '||existing.status
          ||' — بعد: '||(item->'pending_edit'->>'equipment_id')||' · '||(item->'pending_edit'->>'site_id')||' · '||(item->'pending_edit'->>'work_date')||' · '||(item->'pending_edit'->>'hours')||' ساعة · '||coalesce(item->'pending_edit'->>'status','work'));
      elsif (item->>'equipment_id') is distinct from existing.equipment_id
         or (item->>'site_id') is distinct from existing.site_id
         or (item->>'work_date')::date is distinct from existing.work_date
         or (item->>'hours')::numeric is distinct from existing.hours
         or coalesce((item->>'idle_hours')::numeric,0) is distinct from existing.idle_hours
         or nullif(item->>'meter_start','')::numeric is distinct from existing.meter_start
         or nullif(item->>'meter_end','')::numeric is distinct from existing.meter_end
         or coalesce(item->>'status','work') is distinct from existing.status
         or coalesce(item->>'notes','') is distinct from existing.notes
         or coalesce(item->>'late_reason','') is distinct from existing.late_reason then
        if me.role = 'contractor' or not (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب')) then
          raise exception 'log edit forbidden';
        end if;
        if me.role='supervisor' and (existing.site_id <> me.site_id or item->>'site_id' <> me.site_id) then
          raise exception 'supervisor site only';
        end if;
        if not exists(select 1 from public.sites where id=item->>'site_id') then raise exception 'site not found'; end if;
        if (item->>'work_date')::date > current_date then raise exception 'future date'; end if;
        if (item->>'work_date')::date < current_date and length(trim(coalesce(item->>'late_reason',''))) = 0 then
          raise exception 'late reason required';
        end if;
        declare creator public.profiles; eq_name text; old_eq_name text;
        begin
          select * into creator from public.profiles where id=existing.created_by;
          select name into eq_name from public.equipment where id=item->>'equipment_id';
          if eq_name is null then raise exception 'equipment not found'; end if;
          select name into old_eq_name from public.equipment where id=existing.equipment_id;
          update public.logs set
            equipment_id=item->>'equipment_id', site_id=item->>'site_id',
            work_date=(item->>'work_date')::date, hours=(item->>'hours')::numeric,
            idle_hours=coalesce((item->>'idle_hours')::numeric,0),
            meter_start=nullif(item->>'meter_start','')::numeric,
            meter_end=nullif(item->>'meter_end','')::numeric,
            status=coalesce(item->>'status','work'), notes=coalesce(item->>'notes',''),
            is_late=(item->>'work_date')::date < current_date,
            late_reason=case when (item->>'work_date')::date < current_date then coalesce(item->>'late_reason','') else '' end,
            daily_rate=case when item->>'equipment_id' is distinct from existing.equipment_id
              then (select daily_rate from public.equipment where id=item->>'equipment_id') else existing.daily_rate end,
            -- يومية صاحب المعدة ترجع اعتمادًا مزدوجًا بعد التعديل، ويومية الفئات المعتمدة مباشرة تفضل معتمدة.
            approval_status=case
              when creator.role='contractor' then 'pending'
              when creator.role='owner' or trim(coalesce(creator.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب') then 'approved'
              else 'pending' end,
            requires_dual_approval=(creator.role='contractor'),
            monitor_approved_by=null, monitor_approved_at=null,
            supervisor_approved_by=null, supervisor_approved_at=null,
            pending_edit=null, edit_requested_by=null, edit_requested_at=null
          where id=existing.id;
          insert into public.audit(actor,actor_id,action) values(me.name,me.id,
            'تعديل يومية معدة — قبل: '||coalesce(old_eq_name,existing.equipment_id)||' · '||existing.site_id||' · '||existing.work_date||' · '||existing.hours||' ساعة · '||existing.status
            ||' — بعد: '||eq_name||' · '||(item->>'site_id')||' · '||(item->>'work_date')||' · '||(item->>'hours')||' ساعة · '||coalesce(item->>'status','work')
            ||' — سجلها: '||coalesce(creator.name,'—')||case when trim(coalesce(creator.job_title,''))<>'' then ' — '||trim(creator.job_title) else '' end);
        end;
      elsif item->>'approval_status' is distinct from existing.approval_status
         or nullif(item->>'monitor_approved_by','')::uuid is distinct from existing.monitor_approved_by
         or nullif(item->>'supervisor_approved_by','')::uuid is distinct from existing.supervisor_approved_by then
        if existing.approval_status <> 'pending' then raise exception 'log already decided'; end if;
        if existing.created_by = me.id then raise exception 'creator cannot approve own log'; end if;
        if existing.requires_dual_approval then
          -- يومية صاحب المعدة: اعتماد المراقب والمشرف معًا، كلٌّ في خانته، ولا بديل عنهما
          if me.role <> 'supervisor' or not ('approvals'=any(me.permissions)) then
            raise exception 'dual approval: monitor and supervisor only';
          end if;
          if trim(me.job_title) = 'مراقب' then
            if existing.monitor_approved_by is not null then raise exception 'monitor already approved'; end if;
            if item->>'approval_status' = 'rejected' then
              update public.logs set approval_status='rejected' where id=existing.id;
            else
              update public.logs set monitor_approved_by=me.id, monitor_approved_at=now(),
                approval_status=case when supervisor_approved_by is not null then 'approved' else 'pending' end
              where id=existing.id;
            end if;
          elsif trim(me.job_title) = 'مشرف موقع' then
            if existing.supervisor_approved_by is not null then raise exception 'supervisor already approved'; end if;
            if item->>'approval_status' = 'rejected' then
              update public.logs set approval_status='rejected' where id=existing.id;
            else
              update public.logs set supervisor_approved_by=me.id, supervisor_approved_at=now(),
                approval_status=case when monitor_approved_by is not null then 'approved' else 'pending' end
              where id=existing.id;
            end if;
          else
            raise exception 'dual approval: monitor and supervisor only';
          end if;
          insert into public.audit(actor,actor_id,action)
          values(me.name,me.id,'اعتماد مزدوج ('||trim(me.job_title)||') ليومية صاحب معدة: '||coalesce(item->>'approval_status','pending'));
        else
          if not (me.role='owner' or 'approvals'=any(me.permissions)) then
            raise exception 'forbidden approval';
          end if;
          if item->>'approval_status' not in ('approved','rejected') then raise exception 'invalid approval status'; end if;
          update public.logs set approval_status=item->>'approval_status' where id=existing.id;
          insert into public.audit(actor,actor_id,action)
          values(me.name,me.id,'اعتماد/رفض يومية معدة: '||(item->>'approval_status'));
        end if;
      end if;
    end if;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{logs,deletes}','[]'::jsonb)) loop
    if me.role <> 'owner' then raise exception 'forbidden delete'; end if;
    delete from public.logs where id=del_id;
    insert into public.audit(actor,actor_id,action) values(me.name,me.id,'حذف يومية معدة');
  end loop;

  -- شغل السواقين: التسجيل من مراقب موقعه فقط، والاعتماد كالمعدات
  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{driver_logs,upserts}','[]'::jsonb)) loop
    select * into existing_dl from public.driver_logs where id=item->>'id';
    if existing_dl.id is null then
      if not (me.role='supervisor' and 'drivers'=any(me.permissions)) then raise exception 'drivers permission required'; end if;
      if item->>'site_id' <> me.site_id then raise exception 'supervisor site only'; end if;
      insert into public.driver_logs(id,driver_id,vehicle_id,site_id,work_date,trips,hours,notes,created_by,approval_status)
      select item->>'id',d.id,d.vehicle_id,me.site_id,(item->>'work_date')::date,
        coalesce((item->>'trips')::numeric,0),coalesce((item->>'hours')::numeric,0),
        coalesce(item->>'notes',''),me.id,'pending'
      from public.drivers d where d.id=item->>'driver_id';
      if not found then raise exception 'driver not found'; end if;
      insert into public.audit(actor,actor_id,action) values(me.name,me.id,'تسجيل شغل سواق');
    else
      if item->>'approval_status' is distinct from existing_dl.approval_status then
        if not (me.role='owner' or ('approvals'=any(me.permissions) and existing_dl.created_by<>me.id)) then
          raise exception 'forbidden approval';
        end if;
        update public.driver_logs set approval_status=item->>'approval_status' where id=existing_dl.id;
        insert into public.audit(actor,actor_id,action)
        values(me.name,me.id,'اعتماد/رفض شغل سواق: '||(item->>'approval_status'));
      elsif me.role <> 'owner' then
        raise exception 'driver log edit forbidden';
      end if;
    end if;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{driver_logs,deletes}','[]'::jsonb)) loop
    if me.role <> 'owner' then raise exception 'forbidden delete'; end if;
    delete from public.driver_logs where id=del_id;
    insert into public.audit(actor,actor_id,action) values(me.name,me.id,'حذف شغل سواق');
  end loop;
end $$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on function public.my_profile() from public, anon;
revoke all on function public.has_perm(text) from public, anon;
revoke all on function public.get_state() from public, anon;
revoke all on function public.set_logo(text,jsonb) from public, anon;
revoke all on function public.apply_changes(jsonb) from public, anon;
grant execute on function public.get_state() to authenticated;
grant execute on function public.set_logo(text,jsonb) to authenticated;
grant execute on function public.apply_changes(jsonb) to authenticated;

-- ===== إنشاء حساب صاحب الشركة (مرة واحدة، بعد إنشاء مستخدم Auth من اللوحة) =====
-- 1) Authentication > Users > Add user:
--    Email: id<رقم-هوية-صاحب-الشركة>@equipment.atharaltamayoz.sa
--    Password: كلمة المرور (6–20 حرفًا/رقمًا) + Auto Confirm
-- 2) شغّل السطر التالي بعد استبدال الاسم ورقم الهوية (لا ترسلهما في الشات):
-- insert into public.profiles(id,name,job_title,role,national_id)
-- select id,'اسم صاحب الشركة','صاحب الشركة','owner','1XXXXXXXXX' from auth.users
-- where email='id1XXXXXXXXX@equipment.atharaltamayoz.sa';
