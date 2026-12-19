-- المسمى الوظيفي في طلب إنشاء الحساب (التسجيل) — تطبيق المعدات
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor.
-- يحفظ المسمى المختار عند التسجيل في account_requests.job_title،
-- ويظهر لصاحب الشركة/مدير النظام عند مراجعة الطلب، ويُمرَّر عند إنشاء الحساب.
-- المسمى للعرض فقط؛ الصلاحيات تبقى من نوع الحساب/الأذونات.

alter table public.account_requests
  add column if not exists job_title text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'account_requests_job_title_length'
      and conrelid = 'public.account_requests'::regclass
  ) then
    alter table public.account_requests
      add constraint account_requests_job_title_length check (length(job_title) <= 100);
  end if;
end $$;

-- إزالة التوقيع القديم حتى لا يحدث التباس بين نسختين من الدالة.
drop function if exists public.submit_account_request(text,text,text,text,text,text);

create or replace function public.submit_account_request(
  p_kind text,
  p_full_name text,
  p_national_id text,
  p_requested_role text default null,
  p_phone text default '',
  p_note text default '',
  p_job_title text default ''
)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_id text := regexp_replace(coalesce(p_national_id,''), '\D', '', 'g');
  v_name text := left(trim(coalesce(p_full_name,'')), 120);
  v_phone text := left(trim(coalesce(p_phone,'')), 30);
  v_note text := left(trim(coalesce(p_note,'')), 500);
  v_job_title text := left(trim(coalesce(p_job_title,'')), 100);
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
    insert into public.account_requests(kind, full_name, national_id, requested_role, job_title, phone, note)
    values ('create', v_name, v_id, p_requested_role, v_job_title, v_phone, v_note)
    on conflict (national_id, kind) where status = 'pending'
    do update set full_name = excluded.full_name,
                  requested_role = excluded.requested_role,
                  job_title = excluded.job_title,
                  phone = excluded.phone,
                  note = excluded.note;
  else
    -- إعادة التعيين: طلب فقط، ولا تتغير كلمة المرور من هنا أبدًا.
    if v_target is null then return true; end if;
    insert into public.account_requests(kind, full_name, national_id, phone, note, target_user_id)
    values ('reset', v_name, v_id, v_phone, v_note, v_target)
    on conflict (national_id, kind) where status = 'pending' do nothing;
  end if;
  return true;
end $$;

create or replace function public.list_account_requests()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role <> 'owner' then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'full_name', r.full_name,
      'national_id', r.national_id, 'requested_role', r.requested_role,
      'job_title', r.job_title,
      'phone', r.phone, 'note', r.note, 'target_user_id', r.target_user_id,
      'status', r.status, 'created_at', r.created_at
    ) order by r.created_at desc)
    from public.account_requests r
    where r.status = 'pending'
  ), '[]'::jsonb);
end $$;

revoke all on function public.submit_account_request(text,text,text,text,text,text,text) from public;
revoke all on function public.list_account_requests() from public, anon;
grant execute on function public.submit_account_request(text,text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.list_account_requests() to authenticated;

-- تحقق سريع
select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'account_requests' and column_name = 'job_title';
