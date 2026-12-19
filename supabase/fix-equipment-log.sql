-- إصلاح تسجيل يومية المعدة: المالك/مدير النظام يقدر يسجل في أي موقع، والمراقب في موقعه فقط.
-- شغّل الملف كله في Supabase SQL Editor مرة واحدة.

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
    update public.profiles set permissions = coalesce(
      (select array_agg(x) from jsonb_array_elements_text(item->'permissions') x
       where x in ('owners','logs','report','drivers','approvals')), '{}')
    where id=(item->>'id')::uuid and role <> 'owner';
    insert into public.audit(actor,actor_id,action) values (me.name,me.id,'تحديث صلاحيات حساب');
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


revoke all on function public.apply_changes(jsonb) from public, anon;
grant execute on function public.apply_changes(jsonb) to authenticated;
