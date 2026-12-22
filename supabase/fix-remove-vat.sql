-- إزالة ضريبة القيمة المضافة من المعدات: الإجمالي = مبلغ اليوميات فقط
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

update public.supplier_weekly_entries set vat_amount=0, total_amount=subtotal;
select public.refresh_weekly_supplier_entries();
