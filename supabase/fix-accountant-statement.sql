-- المحاسب وكشف حساب أصحاب المعدات — شغّله مرة واحدة في Supabase SQL Editor على قاعدة البيانات الحالية.
-- المحاسب (role=accountant) له كشف الحساب افتراضيًا فقط؛ باقي الأقسام مخفية إلا بمنح صاحب الشركة/مدير النظام.
-- صاحب الشركة/مدير النظام (owner) له كل شيء، وصاحب المعدة/المقاول يرى كشف حسابه هو فقط.
-- بعد تشغيله أعد نشر دالة create-user المحدثة حتى تنشئ حسابات المحاسب بصلاحية statement.

-- 1) السماح بدور accountant في profiles (استبدال قيد الدور أيًا كان اسمه)
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid='public.profiles'::regclass and contype='c'
      and pg_get_constraintdef(oid) ilike '%role%'
      and pg_get_constraintdef(oid) ilike '%supervisor%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.profiles
  add constraint profiles_role_check check (role in ('owner','supervisor','accountant','contractor'));

-- 2) السماح بطلب حساب محاسب إن وجد جدول الطلبات
do $$
declare c record;
begin
  if to_regclass('public.account_requests') is not null then
    for c in
      select conname from pg_constraint
      where conrelid='public.account_requests'::regclass and contype='c'
        and pg_get_constraintdef(oid) ilike '%requested_role%'
    loop
      execute format('alter table public.account_requests drop constraint %I', c.conname);
    end loop;
    alter table public.account_requests
      add constraint account_requests_requested_role_check
      check (requested_role in ('supervisor','accountant','contractor'));
  end if;
end $$;

-- 3) الحسابات الحالية بدور محاسب أو مسمى «محاسب» تأخذ صلاحية كشف الحساب افتراضيًا
update public.profiles
set permissions = (select array_agg(distinct x) from unnest(coalesce(permissions,'{}') || array['statement']) x)
where role='accountant' or trim(job_title)='محاسب';

-- 4) تحديث دوال الصلاحية وجلب البيانات والحفظ (عزل المحاسب: يوميات معتمدة فقط لكشف الحساب)
create or replace function public.has_perm(p text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (role = 'owner' or (role = 'accountant' and p = 'statement') or p = any(permissions))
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
  result jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'no profile'; end if;
  can_money := me.role in ('owner','accountant','contractor') or 'report' = any(me.permissions) or 'owners' = any(me.permissions) or 'statement' = any(me.permissions);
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
      where me.role='owner' or p.id=me.id or p.role in ('owner','supervisor','accountant')), '[]'::jsonb),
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
         or (me.role='accountant' and l.approval_status='approved')
         or (me.role='contractor' and e.owner_id=me.owner_id)
         or (me.role='supervisor' and (l.site_id=me.site_id or 'approvals'=any(me.permissions) or 'report'=any(me.permissions) or 'owners'=any(me.permissions) or 'statement'=any(me.permissions)))), '[]'::jsonb),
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
      then coalesce((select jsonb_agg(jsonb_build_object('id',a.id::text,'actor',a.actor,'actor_id',a.actor_id,'action',a.action,'created_at',a.created_at)
        order by a.created_at desc) from (select * from public.audit order by created_at desc limit 100) a),'[]'::jsonb)
      else '[]'::jsonb end,
    'logo', (select logo from public.company_profile where id=1),
    'logo_dims', (select logo_dims from public.company_profile where id=1)
  ) into result;
  return result;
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

  -- صلاحيات يمنحها صاحب الشركة فقط
  for item in select * from jsonb_array_elements(coalesce(p_changes->'permissions','[]'::jsonb)) loop
    if me.role <> 'owner' then raise exception 'forbidden permissions'; end if;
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
      if me.role not in ('supervisor','owner') then raise exception 'only site supervisor or owner logs equipment'; end if;
      if me.role='supervisor' and item->>'site_id' <> me.site_id then raise exception 'supervisor site only'; end if;
      if me.role='owner' and not exists(select 1 from public.sites where id=item->>'site_id') then raise exception 'site not found'; end if;
      insert into public.logs(id,equipment_id,site_id,work_date,hours,idle_hours,meter_start,meter_end,
        status,notes,created_by,is_late,late_reason,approval_status,daily_rate)
      select item->>'id',e.id,case when me.role='supervisor' then me.site_id else item->>'site_id' end,(item->>'work_date')::date,(item->>'hours')::numeric,
        coalesce((item->>'idle_hours')::numeric,0),
        nullif(item->>'meter_start','')::numeric,nullif(item->>'meter_end','')::numeric,
        coalesce(item->>'status','work'),coalesce(item->>'notes',''),me.id,
        (item->>'work_date')::date < current_date,
        case when (item->>'work_date')::date < current_date then coalesce(item->>'late_reason','') else '' end,
        'pending',e.daily_rate
      from public.equipment e where e.id=item->>'equipment_id';
      if not found then raise exception 'equipment not found'; end if;
      insert into public.audit(actor,actor_id,action)
      values(me.name,me.id,'تسجيل يومية معدة' || case when (item->>'work_date')::date<current_date then ' منسية — سبب التأخير: '||coalesce(item->>'late_reason','') else '' end);
    else
      -- التعديل المسموح أونلاين: تغيير حالة الاعتماد فقط
      if item->>'approval_status' is distinct from existing.approval_status then
        if not (me.role='owner' or ('approvals'=any(me.permissions) and existing.created_by<>me.id)) then
          raise exception 'forbidden approval';
        end if;
        update public.logs set approval_status=item->>'approval_status' where id=existing.id;
        insert into public.audit(actor,actor_id,action)
        values(me.name,me.id,'اعتماد/رفض يومية معدة: '||(item->>'approval_status'));
      elsif me.role <> 'owner' then
        raise exception 'log edit forbidden';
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
      if me.role <> 'supervisor' then raise exception 'only site supervisor logs driver work'; end if;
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


revoke all on function public.has_perm(text) from public, anon;
revoke all on function public.get_state() from public, anon;
revoke all on function public.apply_changes(jsonb) from public, anon;
grant execute on function public.get_state() to authenticated;
grant execute on function public.apply_changes(jsonb) to authenticated;

-- 5) تحديث طلب إنشاء الحساب لقبول المحاسب (إن كان جدول الطلبات موجودًا)
create or replace function public.submit_account_request(
  p_kind text,
  p_full_name text,
  p_national_id text,
  p_requested_role text default null,
  p_phone text default '',
  p_note text default ''
)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_id text := regexp_replace(coalesce(p_national_id,''), '\D', '', 'g');
  v_name text := left(trim(coalesce(p_full_name,'')), 120);
  v_phone text := left(trim(coalesce(p_phone,'')), 30);
  v_note text := left(trim(coalesce(p_note,'')), 500);
  v_target uuid;
begin
  if p_kind not in ('create','reset') then raise exception 'invalid kind'; end if;
  if v_id !~ '^[12][0-9]{9}$' then raise exception 'invalid national id'; end if;

  select id into v_target from public.profiles where national_id = v_id;

  if p_kind = 'create' then
    if length(v_name) = 0 then raise exception 'name required'; end if;
    if p_requested_role not in ('supervisor','accountant','contractor') then raise exception 'invalid role'; end if;
    -- إن كان الحساب موجودًا أصلًا لا ننشئ طلبًا، والرد العام واحد حتى لا نكشف وجود الحساب.
    if v_target is not null then return true; end if;
    insert into public.account_requests(kind, full_name, national_id, requested_role, phone, note)
    values ('create', v_name, v_id, p_requested_role, v_phone, v_note)
    on conflict (national_id, kind) where status = 'pending' do nothing;
  else
    -- إعادة التعيين: طلب فقط، ولا تتغير كلمة المرور من هنا أبدًا.
    -- إن لم يوجد حساب لا ننشئ طلبًا، والرد العام واحد حتى لا نكشف وجود الحساب.
    if v_target is null then return true; end if;
    insert into public.account_requests(kind, full_name, national_id, phone, note, target_user_id)
    values ('reset', v_name, v_id, v_phone, v_note, v_target)
    on conflict (national_id, kind) where status = 'pending' do nothing;
  end if;
  return true;
end $$;


revoke all on function public.submit_account_request(text,text,text,text,text,text) from public;
grant execute on function public.submit_account_request(text,text,text,text,text,text) to anon, authenticated;

-- تحقق سريع: أدوار المحاسب وصلاحياتهم
select name, job_title, role, permissions from public.profiles
where role='accountant' or trim(job_title)='محاسب' order by name;
