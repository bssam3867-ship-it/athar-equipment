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

-- ===== دمج مواصفة الموردين/المشاريع/المعدات الموحدة/اليوميات (إضافي، يحفظ البيانات والحسابات) =====
alter table public.owners add column if not exists contact_person text not null default '';
alter table public.owners add column if not exists phone text not null default '';
alter table public.owners add column if not exists vat_number text not null default '';
alter table public.owners add column if not exists payment_terms text not null default 'أسبوعي';
alter table public.owners add column if not exists notes text not null default '';
alter table public.sites add column if not exists city_district text not null default '';
alter table public.sites add column if not exists gps_coordinates text not null default '';
alter table public.sites add column if not exists site_engineer text not null default '';
alter table public.sites add column if not exists status text not null default 'نشط';
alter table public.equipment add column if not exists plate_serial text not null default '';
alter table public.equipment add column if not exists ownership_type text not null default 'rented';
alter table public.equipment add column if not exists contract_type text not null default 'driver';
alter table public.equipment add column if not exists billing_unit text not null default 'day';
alter table public.equipment add column if not exists unit_rate numeric;
alter table public.equipment add column if not exists overtime_rate numeric;
alter table public.equipment add column if not exists monthly_target_hours numeric not null default 260;
alter table public.equipment add column if not exists current_meter numeric not null default 0;
alter table public.equipment add column if not exists last_maintenance_meter numeric not null default 0;
alter table public.equipment add column if not exists equipment_status text not null default 'working';
update public.equipment e set unit_rate=coalesce(unit_rate,daily_rate), overtime_rate=daily_rate/8,
 ownership_type=case when exists(select 1 from public.owners o where o.id=e.owner_id and o.name='الشركة') then 'company' else ownership_type end;
create unique index if not exists equipment_plate_serial_unique on public.equipment(plate_serial) where plate_serial<>'';
alter table public.logs add column if not exists driver_name text not null default '';
alter table public.logs add column if not exists regular_hours numeric;
alter table public.logs add column if not exists overtime_hours numeric not null default 0;
alter table public.logs add column if not exists downtime_hours numeric;
alter table public.logs add column if not exists gravel_trips numeric not null default 0;
alter table public.logs add column if not exists gravel_trip_price numeric not null default 120;
alter table public.logs add column if not exists soil_trips numeric not null default 0;
alter table public.logs add column if not exists soil_trip_price numeric not null default 90;
alter table public.logs add column if not exists gravel_material_price numeric not null default 0;
alter table public.logs add column if not exists soil_material_price numeric not null default 0;
alter table public.logs add column if not exists material_supplier_id text not null default '';
alter table public.logs add column if not exists material_supplier_name text not null default '';
alter table public.logs add column if not exists material_transporter_type text not null default 'equipment_owner';
alter table public.logs add column if not exists material_transporter_id text not null default '';
alter table public.logs add column if not exists material_transporter_name text not null default '';
alter table public.logs add column if not exists attachment_photo text not null default '';
alter table public.logs add column if not exists gps_location text not null default '';
alter table public.logs add column if not exists rejection_reason text not null default '';
alter table public.logs add column if not exists calc_mode text not null default 'legacy';
alter table public.logs add column if not exists billing_unit text not null default 'day';
alter table public.logs add column if not exists unit_rate numeric;
alter table public.logs add column if not exists overtime_rate numeric;
alter table public.logs add column if not exists ownership_type text not null default 'rented';
-- لا أعمدة ديزل: ردود البحص/التراب فقط. أي أعمدة ديزل تاريخية في قاعدة قائمة تفضل من غير حذف ولا استخدام.
update public.logs set regular_hours=coalesce(regular_hours,hours), downtime_hours=coalesce(downtime_hours,idle_hours), unit_rate=coalesce(unit_rate,daily_rate), overtime_rate=daily_rate/8;
alter table public.company_profile add column if not exists gravel_trip_price numeric not null default 120;
alter table public.company_profile add column if not exists soil_trip_price numeric not null default 90;
alter table public.profiles add column if not exists site_ids text[] not null default '{}';
update public.profiles set site_ids=array[site_id] where site_id is not null and coalesce(cardinality(site_ids),0)=0;
update public.equipment set contract_type='driver' where contract_type in ('driver_diesel','driver_no_diesel');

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


-- ===== شروط الدفع أسبوعي + قيد أسبوعي تلقائي لكل مورد + أرشيف التقارير الأسبوعية =====
-- اليوم 8 ساعات: سعر ساعة الإضافي تلقائيًا = سعر يوم المعدة ÷ 8.
alter table public.owners add column if not exists payment_terms text not null default 'أسبوعي';
alter table public.owners alter column payment_terms set default 'أسبوعي';
update public.owners set payment_terms='أسبوعي' where payment_terms is distinct from 'أسبوعي';
update public.equipment set overtime_rate=daily_rate/8 where overtime_rate is distinct from daily_rate/8;
update public.logs set overtime_rate=daily_rate/8 where overtime_rate is distinct from daily_rate/8;

create table if not exists public.supplier_weekly_entries (
  id text primary key,
  entry_no text not null unique,
  owner_id text not null references public.owners(id) on delete cascade,
  supplier_name text not null,
  week_start date not null,
  week_end date not null,
  payment_terms text not null default 'أسبوعي',
  equipment_amount numeric not null default 0,
  material_amount numeric not null default 0,
  transport_amount numeric not null default 0,
  subtotal numeric not null default 0,
  vat_amount numeric not null default 0,
  total_amount numeric not null default 0,
  logs_count int not null default 0,
  gravel_trips numeric not null default 0,
  soil_trips numeric not null default 0,
  hours numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, week_start),
  check (week_end = week_start + 6)
);
create index if not exists supplier_weekly_entries_week_idx on public.supplier_weekly_entries(week_start desc, owner_id);
alter table public.supplier_weekly_entries enable row level security;

create table if not exists public.weekly_reports (
  id text primary key,
  week_start date not null,
  week_end date not null,
  project_id text not null default '',
  project_name text not null default 'كل المشاريع',
  title text not null,
  html text not null,
  excel_rows jsonb not null default '[]'::jsonb,
  summary text not null default '',
  grand_total numeric not null default 0,
  logs_count int not null default 0,
  content_hash text not null default '',
  version int not null default 1,
  saved_by text not null default '',
  save_reason text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(week_start, project_id),
  check (week_end = week_start + 6),
  check (length(html) > 0)
);
create index if not exists weekly_reports_week_idx on public.weekly_reports(week_start desc, project_id);
alter table public.weekly_reports enable row level security;

create or replace function public.refresh_weekly_supplier_entries()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  with calc as (
    select
      l.id as log_id,
      (l.work_date - (((extract(dow from l.work_date)::int + 1) % 7)))::date as week_start,
      e.owner_id as equipment_owner_id,
      case when coalesce(l.material_supplier_id,'') <> '' then l.material_supplier_id
           when coalesce(l.material_supplier_name,'') = '' then e.owner_id else null end as supplier_owner_id,
      case when coalesce(l.material_transporter_type,'equipment_owner') <> 'other' then e.owner_id
           when coalesce(l.material_transporter_id,'') <> '' then l.material_transporter_id else null end as transporter_owner_id,
      case when coalesce(l.calc_mode,'legacy') <> 'spec'
        then (coalesce(l.hours,0)/8)*l.daily_rate + coalesce(l.overtime_hours,0)*(l.daily_rate/8)
        else (case coalesce(l.billing_unit,e.billing_unit,'day')
                when 'hour' then coalesce(l.regular_hours,l.hours,0)*coalesce(l.unit_rate,e.unit_rate,l.daily_rate)
                when 'month' then coalesce(l.unit_rate,e.unit_rate,l.daily_rate)/30
                else (coalesce(l.regular_hours,l.hours,0)/8)*coalesce(l.unit_rate,e.unit_rate,l.daily_rate) end)
             + coalesce(l.overtime_hours,0)*(l.daily_rate/8)
      end as gross,
      coalesce(l.gravel_trips,0)*least(greatest(coalesce(l.gravel_material_price,0),0),greatest(coalesce(l.gravel_trip_price,120),0))
        + coalesce(l.soil_trips,0)*least(greatest(coalesce(l.soil_material_price,0),0),greatest(coalesce(l.soil_trip_price,90),0)) as material_amount,
      coalesce(l.gravel_trips,0)*(greatest(coalesce(l.gravel_trip_price,120),0)-least(greatest(coalesce(l.gravel_material_price,0),0),greatest(coalesce(l.gravel_trip_price,120),0)))
        + coalesce(l.soil_trips,0)*(greatest(coalesce(l.soil_trip_price,90),0)-least(greatest(coalesce(l.soil_material_price,0),0),greatest(coalesce(l.soil_trip_price,90),0))) as transport_amount,
      coalesce(l.gravel_trips,0) as gravel_trips,
      coalesce(l.soil_trips,0) as soil_trips,
      coalesce(l.hours,0) as hours
    from public.logs l
    join public.equipment e on e.id=l.equipment_id
    where l.approval_status='approved'
  ), contributions as (
    select equipment_owner_id as owner_id, week_start, log_id, gross as equipment_amount, 0::numeric as material_amount, 0::numeric as transport_amount from calc
    union all
    select supplier_owner_id, week_start, log_id, 0, material_amount, 0 from calc
      where supplier_owner_id is not null and exists(select 1 from public.owners o where o.id=calc.supplier_owner_id)
    union all
    select transporter_owner_id, week_start, log_id, 0, 0, transport_amount from calc
      where transporter_owner_id is not null and exists(select 1 from public.owners o where o.id=calc.transporter_owner_id)
  ), amounts as (
    select owner_id, week_start,
      sum(equipment_amount) as equipment_amount,
      sum(material_amount) as material_amount,
      sum(transport_amount) as transport_amount
    from contributions group by owner_id, week_start
  ), owner_logs as (
    select distinct owner_id, week_start, log_id from contributions
  ), log_stats as (
    select ol.owner_id, ol.week_start, count(*)::int as logs_count,
      coalesce(sum(c.gravel_trips),0) as gravel_trips,
      coalesce(sum(c.soil_trips),0) as soil_trips,
      coalesce(sum(case when c.equipment_owner_id=ol.owner_id then c.hours else 0 end),0) as hours
    from owner_logs ol join calc c on c.log_id=ol.log_id and c.week_start=ol.week_start
    group by ol.owner_id, ol.week_start
  ), weeks as (
    select distinct week_start from calc
    union
    select (current_date - (((extract(dow from current_date)::int + 1) % 7)))::date
  ), desired as (
    select
      'weekly-'||o.id||'-'||w.week_start::text as id,
      'WK-'||to_char(w.week_start,'YYYYMMDD')||'-'||o.id as entry_no,
      o.id as owner_id, o.name as supplier_name,
      w.week_start, (w.week_start+6)::date as week_end,
      coalesce(nullif(trim(o.payment_terms),''),'أسبوعي') as payment_terms,
      coalesce(a.equipment_amount,0) as equipment_amount,
      coalesce(a.material_amount,0) as material_amount,
      coalesce(a.transport_amount,0) as transport_amount,
      coalesce(a.equipment_amount,0)+coalesce(a.material_amount,0)+coalesce(a.transport_amount,0) as subtotal,
      coalesce(ls.logs_count,0) as logs_count,
      coalesce(ls.gravel_trips,0) as gravel_trips,
      coalesce(ls.soil_trips,0) as soil_trips,
      coalesce(ls.hours,0) as hours
    from public.owners o
    cross join weeks w
    left join amounts a on a.owner_id=o.id and a.week_start=w.week_start
    left join log_stats ls on ls.owner_id=o.id and ls.week_start=w.week_start
  )
  delete from public.supplier_weekly_entries e
  where not exists(select 1 from desired d where d.owner_id=e.owner_id and d.week_start=e.week_start);

  with calc as (
    select
      l.id as log_id,
      (l.work_date - (((extract(dow from l.work_date)::int + 1) % 7)))::date as week_start,
      e.owner_id as equipment_owner_id,
      case when coalesce(l.material_supplier_id,'') <> '' then l.material_supplier_id
           when coalesce(l.material_supplier_name,'') = '' then e.owner_id else null end as supplier_owner_id,
      case when coalesce(l.material_transporter_type,'equipment_owner') <> 'other' then e.owner_id
           when coalesce(l.material_transporter_id,'') <> '' then l.material_transporter_id else null end as transporter_owner_id,
      case when coalesce(l.calc_mode,'legacy') <> 'spec'
        then (coalesce(l.hours,0)/8)*l.daily_rate + coalesce(l.overtime_hours,0)*(l.daily_rate/8)
        else (case coalesce(l.billing_unit,e.billing_unit,'day')
                when 'hour' then coalesce(l.regular_hours,l.hours,0)*coalesce(l.unit_rate,e.unit_rate,l.daily_rate)
                when 'month' then coalesce(l.unit_rate,e.unit_rate,l.daily_rate)/30
                else (coalesce(l.regular_hours,l.hours,0)/8)*coalesce(l.unit_rate,e.unit_rate,l.daily_rate) end)
             + coalesce(l.overtime_hours,0)*(l.daily_rate/8)
      end as gross,
      coalesce(l.gravel_trips,0)*least(greatest(coalesce(l.gravel_material_price,0),0),greatest(coalesce(l.gravel_trip_price,120),0))
        + coalesce(l.soil_trips,0)*least(greatest(coalesce(l.soil_material_price,0),0),greatest(coalesce(l.soil_trip_price,90),0)) as material_amount,
      coalesce(l.gravel_trips,0)*(greatest(coalesce(l.gravel_trip_price,120),0)-least(greatest(coalesce(l.gravel_material_price,0),0),greatest(coalesce(l.gravel_trip_price,120),0)))
        + coalesce(l.soil_trips,0)*(greatest(coalesce(l.soil_trip_price,90),0)-least(greatest(coalesce(l.soil_material_price,0),0),greatest(coalesce(l.soil_trip_price,90),0))) as transport_amount,
      coalesce(l.gravel_trips,0) as gravel_trips,
      coalesce(l.soil_trips,0) as soil_trips,
      coalesce(l.hours,0) as hours
    from public.logs l
    join public.equipment e on e.id=l.equipment_id
    where l.approval_status='approved'
  ), contributions as (
    select equipment_owner_id as owner_id, week_start, log_id, gross as equipment_amount, 0::numeric as material_amount, 0::numeric as transport_amount from calc
    union all
    select supplier_owner_id, week_start, log_id, 0, material_amount, 0 from calc
      where supplier_owner_id is not null and exists(select 1 from public.owners o where o.id=calc.supplier_owner_id)
    union all
    select transporter_owner_id, week_start, log_id, 0, 0, transport_amount from calc
      where transporter_owner_id is not null and exists(select 1 from public.owners o where o.id=calc.transporter_owner_id)
  ), amounts as (
    select owner_id, week_start, sum(equipment_amount) as equipment_amount,
      sum(material_amount) as material_amount, sum(transport_amount) as transport_amount
    from contributions group by owner_id, week_start
  ), owner_logs as (
    select distinct owner_id, week_start, log_id from contributions
  ), log_stats as (
    select ol.owner_id, ol.week_start, count(*)::int as logs_count,
      coalesce(sum(c.gravel_trips),0) as gravel_trips,
      coalesce(sum(c.soil_trips),0) as soil_trips,
      coalesce(sum(case when c.equipment_owner_id=ol.owner_id then c.hours else 0 end),0) as hours
    from owner_logs ol join calc c on c.log_id=ol.log_id and c.week_start=ol.week_start
    group by ol.owner_id, ol.week_start
  ), weeks as (
    select distinct week_start from calc
    union
    select (current_date - (((extract(dow from current_date)::int + 1) % 7)))::date
  ), desired as (
    select
      'weekly-'||o.id||'-'||w.week_start::text as id,
      'WK-'||to_char(w.week_start,'YYYYMMDD')||'-'||o.id as entry_no,
      o.id as owner_id, o.name as supplier_name,
      w.week_start, (w.week_start+6)::date as week_end,
      coalesce(nullif(trim(o.payment_terms),''),'أسبوعي') as payment_terms,
      coalesce(a.equipment_amount,0) as equipment_amount,
      coalesce(a.material_amount,0) as material_amount,
      coalesce(a.transport_amount,0) as transport_amount,
      coalesce(a.equipment_amount,0)+coalesce(a.material_amount,0)+coalesce(a.transport_amount,0) as subtotal,
      coalesce(ls.logs_count,0) as logs_count,
      coalesce(ls.gravel_trips,0) as gravel_trips,
      coalesce(ls.soil_trips,0) as soil_trips,
      coalesce(ls.hours,0) as hours
    from public.owners o
    cross join weeks w
    left join amounts a on a.owner_id=o.id and a.week_start=w.week_start
    left join log_stats ls on ls.owner_id=o.id and ls.week_start=w.week_start
  )
  insert into public.supplier_weekly_entries(
    id,entry_no,owner_id,supplier_name,week_start,week_end,payment_terms,
    equipment_amount,material_amount,transport_amount,subtotal,vat_amount,total_amount,
    logs_count,gravel_trips,soil_trips,hours,updated_at)
  select id,entry_no,owner_id,supplier_name,week_start,week_end,payment_terms,
    equipment_amount,material_amount,transport_amount,subtotal,0,subtotal,
    logs_count,gravel_trips,soil_trips,hours,now()
  from desired
  on conflict(owner_id, week_start) do update set
    entry_no=excluded.entry_no, supplier_name=excluded.supplier_name, week_end=excluded.week_end,
    payment_terms=excluded.payment_terms, equipment_amount=excluded.equipment_amount,
    material_amount=excluded.material_amount, transport_amount=excluded.transport_amount,
    subtotal=excluded.subtotal, vat_amount=excluded.vat_amount, total_amount=excluded.total_amount,
    logs_count=excluded.logs_count, gravel_trips=excluded.gravel_trips,
    soil_trips=excluded.soil_trips, hours=excluded.hours, updated_at=now();
end $$;

create or replace function public.default_weekly_payment_terms()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(trim(new.payment_terms),'')='' then new.payment_terms:='أسبوعي'; end if;
  return new;
end $$;
drop trigger if exists owners_default_weekly_payment_terms on public.owners;
create trigger owners_default_weekly_payment_terms
before insert or update of payment_terms on public.owners
for each row execute function public.default_weekly_payment_terms();

create or replace function public.auto_overtime_rate()
returns trigger language plpgsql set search_path = public as $$
begin
  new.overtime_rate := new.daily_rate / 8;
  return new;
end $$;
drop trigger if exists equipment_auto_overtime_rate on public.equipment;
create trigger equipment_auto_overtime_rate
before insert or update of daily_rate, overtime_rate on public.equipment
for each row execute function public.auto_overtime_rate();
drop trigger if exists logs_auto_overtime_rate on public.logs;
create trigger logs_auto_overtime_rate
before insert or update of daily_rate, overtime_rate on public.logs
for each row execute function public.auto_overtime_rate();

create or replace function public.refresh_weekly_entries_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_weekly_supplier_entries();
  return null;
end $$;
drop trigger if exists owners_refresh_weekly_entries on public.owners;
create trigger owners_refresh_weekly_entries
after insert or update or delete on public.owners
for each statement execute function public.refresh_weekly_entries_trigger();
drop trigger if exists equipment_refresh_weekly_entries on public.equipment;
create trigger equipment_refresh_weekly_entries
after insert or update or delete on public.equipment
for each statement execute function public.refresh_weekly_entries_trigger();
drop trigger if exists logs_refresh_weekly_entries on public.logs;
create trigger logs_refresh_weekly_entries
after insert or update or delete on public.logs
for each statement execute function public.refresh_weekly_entries_trigger();

select public.refresh_weekly_supplier_entries();
revoke all on function public.refresh_weekly_supplier_entries() from public, anon, authenticated;
revoke all on function public.default_weekly_payment_terms() from public, anon, authenticated;
revoke all on function public.auto_overtime_rate() from public, anon, authenticated;
revoke all on function public.refresh_weekly_entries_trigger() from public, anon, authenticated;

create or replace function public.get_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles;
  can_money boolean;
  can_drivers boolean;
  can_owners boolean; can_projects boolean; can_logs boolean; can_report boolean; can_statement boolean; can_approvals boolean; can_equipment_data boolean; can_weekly_reports boolean;
  result jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'no profile'; end if;
  can_owners := me.role='owner' or 'owners'=any(me.permissions);
  can_projects := me.role='owner' or 'projects'=any(me.permissions);
  can_logs := me.role in ('owner','contractor') or 'logs'=any(me.permissions);
  can_report := me.role='owner' or (me.role<>'supervisor' and 'report'=any(me.permissions));
  can_statement := me.role in ('owner','accountant','contractor') or (me.role<>'supervisor' and 'statement'=any(me.permissions));
  can_approvals := me.role='owner' or 'approvals'=any(me.permissions);
  can_drivers := me.role='owner' or 'drivers'=any(me.permissions);
  can_equipment_data := can_owners or can_projects or can_logs or can_report or can_statement or can_approvals;
  can_money := me.role <> 'supervisor' and (can_owners or can_report or can_statement or can_drivers or me.role='contractor');
  can_weekly_reports := me.role='owner' or (me.role not in ('supervisor','contractor') and 'report'=any(me.permissions));
  if can_money then perform public.refresh_weekly_supplier_entries(); end if;

  select jsonb_build_object(
    'me', jsonb_build_object('id',me.id,'name',me.name,'job_title',me.job_title,'role',me.role,'national_id',me.national_id,
      'permissions',to_jsonb(me.permissions),'can_manage_permissions',me.can_manage_permissions,'site_id',me.site_id,'site_ids',to_jsonb(case when coalesce(cardinality(me.site_ids),0)>0 then me.site_ids when me.site_id is not null then array[me.site_id] else '{}'::text[] end),'owner_id',me.owner_id),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'id',p.id,'name',p.name,'job_title',p.job_title,'role',p.role,
        'national_id', case when p.id=me.id then p.national_id else '******' || right(p.national_id,4) end,
        'permissions', case when me.can_manage_permissions or p.id=me.id then to_jsonb(p.permissions) else '[]'::jsonb end,
        'can_manage_permissions', case when me.can_manage_permissions or p.id=me.id then p.can_manage_permissions else false end,
        'site_id',p.site_id,'site_ids',to_jsonb(case when coalesce(cardinality(p.site_ids),0)>0 then p.site_ids when p.site_id is not null then array[p.site_id] else '{}'::text[] end),'owner_id',p.owner_id) order by p.name)
      from public.profiles p
      where me.role='owner' or p.id=me.id or ((can_logs or can_report or can_statement or can_approvals or can_drivers) and p.role in ('owner','supervisor','accountant')) or (can_approvals and p.role='contractor')), '[]'::jsonb),
    'sites', case when can_equipment_data or can_drivers then coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.sites s where me.role<>'supervisor' or s.id=me.site_id or s.id=any(me.site_ids)), '[]'::jsonb) else '[]'::jsonb end,
    'owners', coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'separate',o.separate,
        'contact_person',case when can_money or o.id=me.owner_id then o.contact_person else '' end,
        'phone',case when can_money or o.id=me.owner_id then o.phone else '' end,
        'vat_number',case when can_money or o.id=me.owner_id then o.vat_number else '' end,
        'payment_terms',case when can_money or o.id=me.owner_id then o.payment_terms else '' end,
        'notes',case when can_money or o.id=me.owner_id then o.notes else '' end) order by o.name) from public.owners o
      where can_equipment_data and (me.role <> 'contractor' or o.id = me.owner_id)), '[]'::jsonb),
    'equipment', coalesce((select jsonb_agg(jsonb_build_object(
        'id',e.id,'owner_id',e.owner_id,'name',e.name,'plate_serial',e.plate_serial,'ownership_type',e.ownership_type,
        'contract_type',e.contract_type,'billing_unit',e.billing_unit,'monthly_target_hours',e.monthly_target_hours,
        'current_meter',e.current_meter,'last_maintenance_meter',e.last_maintenance_meter,'equipment_status',e.equipment_status,
        'daily_rate', case when can_money then e.daily_rate else 0 end,
        'unit_rate', case when can_money then coalesce(e.unit_rate,e.daily_rate) else 0 end,
        'overtime_rate', case when can_money then e.daily_rate/8 else 0 end) order by e.name)
      from public.equipment e
      where can_equipment_data and (me.role <> 'contractor' or e.owner_id = me.owner_id)), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(jsonb_build_object(
        'id',l.id,'equipment_id',l.equipment_id,'site_id',l.site_id,'work_date',l.work_date,
        'hours',l.hours,'idle_hours',l.idle_hours,'meter_start',l.meter_start,'meter_end',l.meter_end,
        'status',l.status,'notes',l.notes,'created_by',l.created_by,'is_late',l.is_late,
        'late_reason',l.late_reason,'approval_status',l.approval_status,'requires_dual_approval',l.requires_dual_approval,'monitor_approved_by',l.monitor_approved_by,'monitor_approved_at',l.monitor_approved_at,'supervisor_approved_by',l.supervisor_approved_by,'supervisor_approved_at',l.supervisor_approved_at,
        'pending_edit',case when can_money then l.pending_edit else l.pending_edit - 'gravel_trip_price' - 'soil_trip_price' - 'gravel_material_price' - 'soil_material_price' - 'diesel_liters' - 'diesel_unit_price' - 'deduct_diesel' end,'edit_requested_by',l.edit_requested_by,'edit_requested_at',l.edit_requested_at,
        'driver_name',l.driver_name,'regular_hours',l.regular_hours,'overtime_hours',l.overtime_hours,'downtime_hours',l.downtime_hours,
        'equipment_name',e.name,'equipment_owner_id',e.owner_id,'equipment_owner_name',(select o.name from public.owners o where o.id=e.owner_id),
        'gravel_trips',l.gravel_trips,'gravel_trip_price',case when can_money then l.gravel_trip_price else 0 end,'gravel_material_price',case when can_money then l.gravel_material_price else 0 end,'soil_trips',l.soil_trips,'soil_trip_price',case when can_money then l.soil_trip_price else 0 end,'soil_material_price',case when can_money then l.soil_material_price else 0 end,
        'material_supplier_id',l.material_supplier_id,'material_supplier_name',l.material_supplier_name,'material_transporter_type',l.material_transporter_type,'material_transporter_id',l.material_transporter_id,'material_transporter_name',l.material_transporter_name,
        'attachment_photo',l.attachment_photo,'gps_location',l.gps_location,'rejection_reason',l.rejection_reason,
        'calc_mode',l.calc_mode,'billing_unit',l.billing_unit,'ownership_type',l.ownership_type,
        'unit_rate',case when can_money then l.unit_rate else 0 end,'overtime_rate',case when can_money then l.daily_rate/8 else 0 end,
        'daily_rate', case when can_money then l.daily_rate else 0 end,
        'created_at',l.created_at) order by l.work_date desc)
      from public.logs l join public.equipment e on e.id=l.equipment_id
      where (me.role='owner')
         or (me.role='contractor' and ((e.owner_id=me.owner_id and (can_logs or (can_statement and l.approval_status='approved') or (can_report and l.approval_status='approved'))) or (can_statement and l.approval_status='approved' and (l.material_supplier_id=me.owner_id or l.material_transporter_id=me.owner_id))))
         or (me.role<>'contractor' and (
              (can_logs and (me.role<>'supervisor' or l.site_id=me.site_id or l.site_id=any(me.site_ids)))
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
    'weekly_entries', case when can_money then coalesce((select jsonb_agg(to_jsonb(w) order by w.week_start, w.supplier_name) from public.supplier_weekly_entries w where me.role <> 'contractor' or w.owner_id=me.owner_id),'[]'::jsonb) else '[]'::jsonb end,
    'weekly_reports', case when can_weekly_reports then coalesce((select jsonb_agg(to_jsonb(r) order by r.week_start desc, r.project_name) from public.weekly_reports r),'[]'::jsonb) else '[]'::jsonb end,
    'audit', case when can_approvals
      then coalesce((select jsonb_agg(jsonb_build_object('id',a.id::text,'actor',a.actor,'actor_id',a.actor_id,'action',a.action,'created_at',a.created_at)
        order by a.created_at desc) from (select * from public.audit order by created_at desc limit 100) a),'[]'::jsonb)
      else '[]'::jsonb end,
    'logo', (select logo from public.company_profile where id=1),
    'logo_dims', (select logo_dims from public.company_profile where id=1),
    'gravel_trip_price', case when can_money then coalesce((select gravel_trip_price from public.company_profile where id=1),120) else 0 end,
    'soil_trip_price', case when can_money then coalesce((select soil_trip_price from public.company_profile where id=1),90) else 0 end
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
         where x in ('owners','projects','logs','report','statement','drivers','approvals')
        union all select 'statement') granted)
      else coalesce(
      (select array_agg(x) from jsonb_array_elements_text(item->'permissions') x
       where x in ('owners','projects','logs','report','statement','drivers','approvals')), '{}') end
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
  for item in select * from jsonb_array_elements(coalesce(p_changes->'site_assignments','[]'::jsonb)) loop
    if me.role <> 'owner' then raise exception 'forbidden site assignment'; end if;
    update public.profiles set
      site_ids=coalesce((select array_agg(x) from jsonb_array_elements_text(item->'site_ids') x where exists(select 1 from public.sites s where s.id=x)),'{}'),
      site_id=(select x from jsonb_array_elements_text(item->'site_ids') x where exists(select 1 from public.sites s where s.id=x) limit 1)
    where id=(item->>'id')::uuid and role='supervisor';
    insert into public.audit(actor,actor_id,action) values(me.name,me.id,'ربط مراقب بالمشاريع/المواقع');
  end loop;
  if p_changes ? 'trip_prices' then
    if not (me.role='owner' or (me.role='accountant' and 'owners'=any(me.permissions))) then raise exception 'forbidden trip prices'; end if;
    update public.company_profile set
      gravel_trip_price=greatest(0,coalesce((p_changes#>>'{trip_prices,gravel}')::numeric,gravel_trip_price)),
      soil_trip_price=greatest(0,coalesce((p_changes#>>'{trip_prices,soil}')::numeric,soil_trip_price)) where id=1;
    insert into public.audit(actor,actor_id,action) values(me.name,me.id,'تعديل أسعار ردود البحص والتراب');
  end if;

  -- أرشيف التقارير الأسبوعية: نفس التقرير المطبوع محفوظ ويرجع له
  if p_changes ? 'weekly_reports' then
    if not (me.role='owner' or (me.role not in ('supervisor','contractor') and 'report'=any(me.permissions))) then
      raise exception 'forbidden weekly reports';
    end if;
    for item in select * from jsonb_array_elements(coalesce(p_changes#>'{weekly_reports,upserts}','[]'::jsonb)) loop
      if (item->>'week_end')::date <> (item->>'week_start')::date + 6 then raise exception 'invalid weekly report week'; end if;
      if coalesce(item->>'project_id','') <> '' and not exists(select 1 from public.sites s where s.id=item->>'project_id') then
        raise exception 'weekly report project not found';
      end if;
      insert into public.weekly_reports(
        id,week_start,week_end,project_id,project_name,title,html,excel_rows,summary,
        grand_total,logs_count,content_hash,version,saved_by,save_reason,created_at,updated_at)
      values(
        item->>'id',(item->>'week_start')::date,(item->>'week_end')::date,
        coalesce(item->>'project_id',''),coalesce(nullif(item->>'project_name',''),'كل المشاريع'),
        coalesce(nullif(item->>'title',''),'التقرير الأسبوعي لليوميات'),item->>'html',
        coalesce(item->'excel_rows','[]'::jsonb),coalesce(item->>'summary',''),
        coalesce((item->>'grand_total')::numeric,0),coalesce((item->>'logs_count')::int,0),
        coalesce(item->>'content_hash',''),greatest(coalesce((item->>'version')::int,1),1),
        me.name,coalesce(nullif(item->>'save_reason',''),'manual'),
        coalesce((item->>'created_at')::timestamptz,now()),now())
      on conflict(id) do update set
        week_start=excluded.week_start,week_end=excluded.week_end,project_id=excluded.project_id,
        project_name=excluded.project_name,title=excluded.title,html=excluded.html,
        excel_rows=excluded.excel_rows,summary=excluded.summary,grand_total=excluded.grand_total,
        logs_count=excluded.logs_count,content_hash=excluded.content_hash,version=excluded.version,
        saved_by=excluded.saved_by,save_reason=excluded.save_reason,updated_at=now();
      insert into public.audit(actor,actor_id,action)
      values(me.name,me.id,'حفظ تقرير أسبوعي في قسم التقارير الأسبوعية: '||(item->>'week_start')||' ← '||(item->>'week_end'));
    end loop;
    for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{weekly_reports,deletes}','[]'::jsonb)) loop
      if me.role <> 'owner' then raise exception 'forbidden delete weekly report'; end if;
      delete from public.weekly_reports where id=del_id;
      insert into public.audit(actor,actor_id,action) values(me.name,me.id,'حذف تقرير أسبوعي محفوظ');
    end loop;
  end if;
  if (p_changes ? 'sites' and not (me.role='owner' or 'projects'=any(me.permissions)))
     or ((p_changes ? 'owners' or p_changes ? 'equipment') and not (me.role='owner' or 'owners'=any(me.permissions)))
     or ((p_changes ? 'vehicles' or p_changes ? 'drivers' or p_changes ? 'violations') and not (me.role='owner' or 'drivers'=any(me.permissions))) then
    raise exception 'forbidden';
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{sites,upserts}','[]'::jsonb)) loop
    insert into public.sites(id,name,city_district,gps_coordinates,site_engineer,status)
    values(item->>'id',trim(item->>'name'),coalesce(item->>'city_district',''),coalesce(item->>'gps_coordinates',''),coalesce(item->>'site_engineer',''),coalesce(nullif(item->>'status',''),'نشط'))
    on conflict(id) do update set name=excluded.name,city_district=excluded.city_district,gps_coordinates=excluded.gps_coordinates,site_engineer=excluded.site_engineer,status=excluded.status;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{sites,deletes}','[]'::jsonb)) loop
    delete from public.sites where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{owners,upserts}','[]'::jsonb)) loop
    if coalesce(item->>'phone','')<>'' and item->>'phone' !~ '^05[0-9]{8}$' then raise exception 'invalid supplier phone'; end if;
    if coalesce(item->>'vat_number','')<>'' and item->>'vat_number' !~ '^[0-9]{15}$' then raise exception 'invalid supplier VAT number'; end if;
    insert into public.owners(id,name,separate,contact_person,phone,vat_number,payment_terms,notes)
    values(item->>'id',trim(item->>'name'),coalesce((item->>'separate')::boolean,false),coalesce(item->>'contact_person',''),coalesce(item->>'phone',''),coalesce(item->>'vat_number',''),coalesce(nullif(item->>'payment_terms',''),'أسبوعي'),coalesce(item->>'notes',''))
    on conflict(id) do update set name=excluded.name,separate=excluded.separate,contact_person=excluded.contact_person,phone=excluded.phone,vat_number=excluded.vat_number,payment_terms=excluded.payment_terms,notes=excluded.notes;
  end loop;
  for del_id in select * from jsonb_array_elements_text(coalesce(p_changes#>'{owners,deletes}','[]'::jsonb)) loop
    delete from public.owners where id=del_id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_changes#>'{equipment,upserts}','[]'::jsonb)) loop
    insert into public.equipment(id,owner_id,name,daily_rate,plate_serial,ownership_type,contract_type,billing_unit,unit_rate,overtime_rate,monthly_target_hours,current_meter,last_maintenance_meter,equipment_status)
    values(item->>'id',item->>'owner_id',trim(item->>'name'),(item->>'daily_rate')::numeric,coalesce(item->>'plate_serial',''),
      coalesce(nullif(item->>'ownership_type',''),'rented'),case when coalesce(nullif(item->>'contract_type',''),'driver')='equipment_only' then 'equipment_only' else 'driver' end,
      coalesce(nullif(item->>'billing_unit',''),'day'),coalesce((item->>'unit_rate')::numeric,(item->>'daily_rate')::numeric),
      (item->>'daily_rate')::numeric/8,
      coalesce((item->>'monthly_target_hours')::numeric,260),coalesce((item->>'current_meter')::numeric,0),
      coalesce((item->>'last_maintenance_meter')::numeric,0),coalesce(nullif(item->>'equipment_status',''),'working'))
    on conflict(id) do update set owner_id=excluded.owner_id,name=excluded.name,daily_rate=excluded.daily_rate,plate_serial=excluded.plate_serial,
      ownership_type=excluded.ownership_type,contract_type=excluded.contract_type,billing_unit=excluded.billing_unit,unit_rate=excluded.unit_rate,
      overtime_rate=excluded.overtime_rate,monthly_target_hours=excluded.monthly_target_hours,current_meter=excluded.current_meter,
      last_maintenance_meter=excluded.last_maintenance_meter,equipment_status=excluded.equipment_status;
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
      if me.role='supervisor' and not (item->>'site_id'=me.site_id or item->>'site_id'=any(me.site_ids)) then raise exception 'supervisor site only'; end if;
      if me.role='supervisor' and (item->>'work_date')::date < current_date - 2
         and not ('late_logs'=any(me.permissions) or trim(coalesce(me.job_title,'')) in ('مدير مشروع','مدير النظام','صاحب الشركة')) then
        raise exception 'forgotten log over 48 hours needs special permission'; end if;
      if me.role in ('owner','contractor') and not exists(select 1 from public.sites where id=item->>'site_id') then raise exception 'site not found'; end if;
      if me.role='contractor' and not exists(select 1 from public.equipment e where e.id=item->>'equipment_id' and e.owner_id=me.owner_id) then raise exception 'contractor own equipment only'; end if;
      if nullif(item->>'meter_start','')::numeric is not null and nullif(item->>'meter_end','')::numeric is not null
         and nullif(item->>'meter_end','')::numeric < nullif(item->>'meter_start','')::numeric then raise exception 'meter end before start'; end if;
      insert into public.logs(id,equipment_id,site_id,work_date,hours,idle_hours,meter_start,meter_end,
        status,notes,created_by,is_late,late_reason,approval_status,requires_dual_approval,daily_rate,
        driver_name,regular_hours,overtime_hours,downtime_hours,gravel_trips,gravel_trip_price,soil_trips,soil_trip_price,gravel_material_price,soil_material_price,material_supplier_id,material_supplier_name,material_transporter_type,material_transporter_id,material_transporter_name,
        attachment_photo,gps_location,calc_mode,billing_unit,unit_rate,overtime_rate,ownership_type)
      select item->>'id',e.id,item->>'site_id',(item->>'work_date')::date,(item->>'hours')::numeric,
        coalesce((item->>'idle_hours')::numeric,0),
        nullif(item->>'meter_start','')::numeric,nullif(item->>'meter_end','')::numeric,
        coalesce(item->>'status','work'),coalesce(item->>'notes',''),me.id,
        (item->>'work_date')::date < current_date,
        case when (item->>'work_date')::date < current_date then coalesce(item->>'late_reason','') else '' end,
        case when me.role <> 'contractor' and (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب')) then 'approved' else 'pending' end,me.role='contractor',e.daily_rate,
        coalesce(item->>'driver_name',''),coalesce((item->>'regular_hours')::numeric,(item->>'hours')::numeric),
        coalesce((item->>'overtime_hours')::numeric,0),coalesce((item->>'downtime_hours')::numeric,(item->>'idle_hours')::numeric,0),
        greatest(0,coalesce((item->>'gravel_trips')::numeric,0)),
        case when me.role='supervisor' then coalesce((select gravel_trip_price from public.company_profile where id=1),120) else greatest(0,coalesce((item->>'gravel_trip_price')::numeric,(select gravel_trip_price from public.company_profile where id=1),120)) end,
        greatest(0,coalesce((item->>'soil_trips')::numeric,0)),
        case when me.role='supervisor' then coalesce((select soil_trip_price from public.company_profile where id=1),90) else greatest(0,coalesce((item->>'soil_trip_price')::numeric,(select soil_trip_price from public.company_profile where id=1),90)) end,
        case when me.role='supervisor' then 0 else least(greatest(0,coalesce((item->>'gravel_trip_price')::numeric,(select gravel_trip_price from public.company_profile where id=1),120)),greatest(0,coalesce((item->>'gravel_material_price')::numeric,0))) end,
        case when me.role='supervisor' then 0 else least(greatest(0,coalesce((item->>'soil_trip_price')::numeric,(select soil_trip_price from public.company_profile where id=1),90)),greatest(0,coalesce((item->>'soil_material_price')::numeric,0))) end,
        case when exists(select 1 from public.owners o where o.id=item->>'material_supplier_id') then item->>'material_supplier_id' when length(trim(coalesce(item->>'material_supplier_name','')))>0 then '' else e.owner_id end,
        case when exists(select 1 from public.owners o where o.id=item->>'material_supplier_id') then (select o.name from public.owners o where o.id=item->>'material_supplier_id') when length(trim(coalesce(item->>'material_supplier_name','')))>0 then left(trim(item->>'material_supplier_name'),200) else (select o.name from public.owners o where o.id=e.owner_id) end,
        case when item->>'material_transporter_type'='other' then 'other' else 'equipment_owner' end,
        case when item->>'material_transporter_type'='other' and exists(select 1 from public.owners o where o.id=item->>'material_transporter_id') then item->>'material_transporter_id' when item->>'material_transporter_type'='other' then '' else e.owner_id end,
        case when item->>'material_transporter_type'='other' and exists(select 1 from public.owners o where o.id=item->>'material_transporter_id') then (select o.name from public.owners o where o.id=item->>'material_transporter_id') when item->>'material_transporter_type'='other' then left(trim(coalesce(item->>'material_transporter_name','')),200) else (select o.name from public.owners o where o.id=e.owner_id) end,
        coalesce(item->>'attachment_photo',''),coalesce(item->>'gps_location',''),
        coalesce(nullif(item->>'calc_mode',''),'spec'),coalesce(nullif(item->>'billing_unit',''),e.billing_unit,'day'),
        coalesce((item->>'unit_rate')::numeric,e.unit_rate,e.daily_rate),e.daily_rate/8,
        coalesce(nullif(item->>'ownership_type',''),e.ownership_type,'rented')
      from public.equipment e where e.id=item->>'equipment_id';
      update public.equipment set current_meter=greatest(current_meter,coalesce(nullif(item->>'meter_end','')::numeric,current_meter))
      where id=item->>'equipment_id' and me.role <> 'contractor'
        and (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب'));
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
           or coalesce(item->>'notes','') is distinct from existing.notes
           or coalesce((item->>'gravel_trips')::numeric,0) is distinct from existing.gravel_trips
           or coalesce((item->>'soil_trips')::numeric,0) is distinct from existing.soil_trips
           or coalesce((item->>'gravel_trip_price')::numeric,existing.gravel_trip_price) is distinct from existing.gravel_trip_price
           or coalesce((item->>'soil_trip_price')::numeric,existing.soil_trip_price) is distinct from existing.soil_trip_price
           or coalesce((item->>'gravel_material_price')::numeric,existing.gravel_material_price) is distinct from existing.gravel_material_price
           or coalesce((item->>'soil_material_price')::numeric,existing.soil_material_price) is distinct from existing.soil_material_price
           or coalesce(item->>'material_supplier_id','') is distinct from existing.material_supplier_id
           or coalesce(item->>'material_supplier_name','') is distinct from existing.material_supplier_name
           or coalesce(item->>'material_transporter_type','equipment_owner') is distinct from existing.material_transporter_type
           or coalesce(item->>'material_transporter_id','') is distinct from existing.material_transporter_id
           or coalesce(item->>'material_transporter_name','') is distinct from existing.material_transporter_name then
          -- موافقة: صاحب الشركة أو مدير النظام فقط، والسيرفر يطبق القيم المطلوبة المخزنة نفسها
          if not (me.role='owner' and me.can_manage_permissions and trim(coalesce(me.job_title,''))='مدير النظام') then
            raise exception 'edit approval: system administrator only';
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
              driver_name=coalesce(pend->>'driver_name',driver_name), regular_hours=coalesce((pend->>'regular_hours')::numeric,(pend->>'hours')::numeric),
              overtime_hours=coalesce((pend->>'overtime_hours')::numeric,overtime_hours), downtime_hours=coalesce((pend->>'downtime_hours')::numeric,downtime_hours),
              gravel_trips=greatest(0,coalesce((pend->>'gravel_trips')::numeric,gravel_trips)),
              gravel_trip_price=case when (select role from public.profiles where id=existing.edit_requested_by)='supervisor' then coalesce((select gravel_trip_price from public.company_profile where id=1),120) else greatest(0,coalesce((pend->>'gravel_trip_price')::numeric,gravel_trip_price)) end,
              soil_trips=greatest(0,coalesce((pend->>'soil_trips')::numeric,soil_trips)),
              soil_trip_price=case when (select role from public.profiles where id=existing.edit_requested_by)='supervisor' then coalesce((select soil_trip_price from public.company_profile where id=1),90) else greatest(0,coalesce((pend->>'soil_trip_price')::numeric,soil_trip_price)) end,
              gravel_material_price=case when (select role from public.profiles where id=existing.edit_requested_by)='supervisor' then gravel_material_price else least(greatest(0,coalesce((pend->>'gravel_trip_price')::numeric,gravel_trip_price)),greatest(0,coalesce((pend->>'gravel_material_price')::numeric,gravel_material_price))) end,
              soil_material_price=case when (select role from public.profiles where id=existing.edit_requested_by)='supervisor' then soil_material_price else least(greatest(0,coalesce((pend->>'soil_trip_price')::numeric,soil_trip_price)),greatest(0,coalesce((pend->>'soil_material_price')::numeric,soil_material_price))) end,
              material_supplier_id=coalesce(pend->>'material_supplier_id',material_supplier_id), material_supplier_name=left(coalesce(pend->>'material_supplier_name',material_supplier_name),200),
              material_transporter_type=case when pend->>'material_transporter_type'='other' then 'other' else 'equipment_owner' end,
              material_transporter_id=coalesce(pend->>'material_transporter_id',material_transporter_id), material_transporter_name=left(coalesce(pend->>'material_transporter_name',material_transporter_name),200),
              attachment_photo=coalesce(nullif(pend->>'attachment_photo',''),attachment_photo),
              gps_location=coalesce(pend->>'gps_location',gps_location), calc_mode=coalesce(nullif(pend->>'calc_mode',''),calc_mode),
              billing_unit=coalesce(nullif(pend->>'billing_unit',''),billing_unit), unit_rate=coalesce((pend->>'unit_rate')::numeric,unit_rate),
              overtime_rate=daily_rate/8, ownership_type=coalesce(nullif(pend->>'ownership_type',''),ownership_type),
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
              'موافقة مدير النظام على تعديل يومية — قبل: '||coalesce(old_eq_name,existing.equipment_id)||' · '||existing.site_id||' · '||existing.work_date||' · '||existing.hours||' ساعة · '||existing.status
              ||' — بعد: '||eq_name||' · '||(pend->>'site_id')||' · '||(pend->>'work_date')||' · '||(pend->>'hours')||' ساعة · '||coalesce(pend->>'status','work'));
          end;
        else
          -- رفض: صاحب الشركة أو مدير النظام فقط (أو إلغاء من طالب التعديل نفسه)
          if not ((me.role='owner' and me.can_manage_permissions and trim(coalesce(me.job_title,''))='مدير النظام')
                  or existing.edit_requested_by = me.id) then
            raise exception 'edit rejection: system administrator only';
          end if;
          insert into public.audit(actor,actor_id,action) values(me.name,me.id,
            case when existing.edit_requested_by = me.id and me.role <> 'owner'
              then 'إلغاء طلب تعديل يومية معدة' else 'رفض مدير النظام طلب تعديل يومية معدة' end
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
        if me.role='contractor' or not (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب')) then
          raise exception 'edit request forbidden';
        end if;
        if me.role='supervisor' and not ((existing.site_id=me.site_id or existing.site_id=any(me.site_ids)) and (item->'pending_edit'->>'site_id'=me.site_id or item->'pending_edit'->>'site_id'=any(me.site_ids))) then
          raise exception 'supervisor site only';
        end if;
        if not exists(select 1 from public.equipment where id=item->'pending_edit'->>'equipment_id') then raise exception 'equipment not found'; end if;
        if not exists(select 1 from public.sites where id=item->'pending_edit'->>'site_id') then raise exception 'site not found'; end if;
        if (item->'pending_edit'->>'work_date')::date > current_date then raise exception 'future date'; end if;
        if (item->'pending_edit'->>'work_date')::date < current_date and length(trim(coalesce(item->'pending_edit'->>'late_reason',''))) = 0 then
          raise exception 'late reason required';
        end if;
        if me.role='supervisor' and (item->'pending_edit'->>'work_date')::date < current_date - 2
           and not ('late_logs'=any(me.permissions) or trim(coalesce(me.job_title,'')) in ('مدير مشروع','مدير النظام','صاحب الشركة')) then
          raise exception 'forgotten log over 48 hours needs special permission'; end if;
        update public.logs set pending_edit=
          (case when me.role='supervisor'
                then (item->'pending_edit') || jsonb_build_object(
                  'gravel_trip_price',coalesce((select gravel_trip_price from public.company_profile where id=1),120),
                  'soil_trip_price',coalesce((select soil_trip_price from public.company_profile where id=1),90),
                  'gravel_material_price',existing.gravel_material_price,
                  'soil_material_price',existing.soil_material_price)
                else item->'pending_edit' end)
          - 'diesel_liters' - 'diesel_unit_price' - 'deduct_diesel',
          edit_requested_by=me.id, edit_requested_at=now()
        where id=existing.id;
        insert into public.audit(actor,actor_id,action) values(me.name,me.id,
          'طلب تعديل يومية معدة بانتظار موافقة مدير النظام — قبل: '||existing.equipment_id||' · '||existing.site_id||' · '||existing.work_date||' · '||existing.hours||' ساعة · '||existing.status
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
         or coalesce(item->>'late_reason','') is distinct from existing.late_reason
         or coalesce((item->>'gravel_trips')::numeric,0) is distinct from existing.gravel_trips
         or coalesce((item->>'soil_trips')::numeric,0) is distinct from existing.soil_trips
         or (me.role<>'supervisor' and coalesce((item->>'gravel_trip_price')::numeric,existing.gravel_trip_price) is distinct from existing.gravel_trip_price)
         or (me.role<>'supervisor' and coalesce((item->>'soil_trip_price')::numeric,existing.soil_trip_price) is distinct from existing.soil_trip_price)
         or (me.role<>'supervisor' and coalesce((item->>'gravel_material_price')::numeric,existing.gravel_material_price) is distinct from existing.gravel_material_price)
         or (me.role<>'supervisor' and coalesce((item->>'soil_material_price')::numeric,existing.soil_material_price) is distinct from existing.soil_material_price)
         or coalesce(item->>'material_supplier_id','') is distinct from existing.material_supplier_id
         or coalesce(item->>'material_supplier_name','') is distinct from existing.material_supplier_name
         or coalesce(item->>'material_transporter_type','equipment_owner') is distinct from existing.material_transporter_type
         or coalesce(item->>'material_transporter_id','') is distinct from existing.material_transporter_id
         or coalesce(item->>'material_transporter_name','') is distinct from existing.material_transporter_name then
        if me.role = 'contractor' or not (me.role='owner' or trim(coalesce(me.job_title,'')) in ('صاحب الشركة','مدير النظام','مهندس موقع','مراقب')) then
          raise exception 'log edit forbidden';
        end if;
        if me.role='supervisor' and not ((existing.site_id=me.site_id or existing.site_id=any(me.site_ids)) and (item->>'site_id'=me.site_id or item->>'site_id'=any(me.site_ids))) then
          raise exception 'supervisor site only';
        end if;
        if not exists(select 1 from public.sites where id=item->>'site_id') then raise exception 'site not found'; end if;
        if (item->>'work_date')::date > current_date then raise exception 'future date'; end if;
        if (item->>'work_date')::date < current_date and length(trim(coalesce(item->>'late_reason',''))) = 0 then
          raise exception 'late reason required';
        end if;
        if me.role='supervisor' and (item->>'work_date')::date < current_date - 2
           and not ('late_logs'=any(me.permissions) or trim(coalesce(me.job_title,'')) in ('مدير مشروع','مدير النظام','صاحب الشركة')) then
          raise exception 'forgotten log over 48 hours needs special permission'; end if;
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
            driver_name=coalesce(item->>'driver_name',driver_name), regular_hours=coalesce((item->>'regular_hours')::numeric,(item->>'hours')::numeric),
            overtime_hours=coalesce((item->>'overtime_hours')::numeric,overtime_hours), downtime_hours=coalesce((item->>'downtime_hours')::numeric,downtime_hours),
            gravel_trips=greatest(0,coalesce((item->>'gravel_trips')::numeric,gravel_trips)),
            gravel_trip_price=case when me.role='supervisor' then gravel_trip_price else greatest(0,coalesce((item->>'gravel_trip_price')::numeric,gravel_trip_price)) end,
            soil_trips=greatest(0,coalesce((item->>'soil_trips')::numeric,soil_trips)),
            soil_trip_price=case when me.role='supervisor' then soil_trip_price else greatest(0,coalesce((item->>'soil_trip_price')::numeric,soil_trip_price)) end,
            gravel_material_price=case when me.role='supervisor' then gravel_material_price else least(greatest(0,coalesce((item->>'gravel_trip_price')::numeric,gravel_trip_price)),greatest(0,coalesce((item->>'gravel_material_price')::numeric,gravel_material_price))) end,
            soil_material_price=case when me.role='supervisor' then soil_material_price else least(greatest(0,coalesce((item->>'soil_trip_price')::numeric,soil_trip_price)),greatest(0,coalesce((item->>'soil_material_price')::numeric,soil_material_price))) end,
            material_supplier_id=coalesce(item->>'material_supplier_id',material_supplier_id), material_supplier_name=left(coalesce(item->>'material_supplier_name',material_supplier_name),200),
            material_transporter_type=case when item->>'material_transporter_type'='other' then 'other' else 'equipment_owner' end,
            material_transporter_id=coalesce(item->>'material_transporter_id',material_transporter_id), material_transporter_name=left(coalesce(item->>'material_transporter_name',material_transporter_name),200),
            attachment_photo=coalesce(nullif(item->>'attachment_photo',''),attachment_photo),
            gps_location=coalesce(item->>'gps_location',gps_location), calc_mode=coalesce(nullif(item->>'calc_mode',''),calc_mode),
            billing_unit=coalesce(nullif(item->>'billing_unit',''),billing_unit), unit_rate=coalesce((item->>'unit_rate')::numeric,unit_rate),
            overtime_rate=daily_rate/8, ownership_type=coalesce(nullif(item->>'ownership_type',''),ownership_type),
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
              update public.logs set approval_status='rejected', rejection_reason=coalesce(nullif(item->>'rejection_reason',''),'مرفوض') where id=existing.id;
            else
              update public.logs set monitor_approved_by=me.id, monitor_approved_at=now(),
                approval_status=case when supervisor_approved_by is not null then 'approved' else 'pending' end
              where id=existing.id;
            end if;
          elsif trim(me.job_title) = 'مشرف موقع' then
            if existing.supervisor_approved_by is not null then raise exception 'supervisor already approved'; end if;
            if item->>'approval_status' = 'rejected' then
              update public.logs set approval_status='rejected', rejection_reason=coalesce(nullif(item->>'rejection_reason',''),'مرفوض') where id=existing.id;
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
          update public.logs set approval_status=item->>'approval_status', rejection_reason=case when item->>'approval_status'='rejected' then coalesce(nullif(item->>'rejection_reason',''),'مرفوض') else '' end where id=existing.id;
          insert into public.audit(actor,actor_id,action)
          values(me.name,me.id,'اعتماد/رفض يومية معدة: '||(item->>'approval_status'));
        end if;
      end if;
      update public.equipment e set current_meter=greatest(e.current_meter,coalesce(existing.meter_end,e.current_meter))
      from public.logs l where l.id=existing.id and l.approval_status='approved' and e.id=l.equipment_id;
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
      if not (item->>'site_id'=me.site_id or item->>'site_id'=any(me.site_ids)) then raise exception 'supervisor site only'; end if;
      insert into public.driver_logs(id,driver_id,vehicle_id,site_id,work_date,trips,hours,notes,created_by,approval_status)
      select item->>'id',d.id,d.vehicle_id,item->>'site_id',(item->>'work_date')::date,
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
