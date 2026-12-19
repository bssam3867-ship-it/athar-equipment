-- طلبات إنشاء الحساب وإعادة تعيين كلمة المرور — تطبيق المعدات
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor بعد schema.sql.
-- الأمان: الزائر (anon) يرسل طلبًا فقط عبر RPC، ولا يقرأ أي جدول.
-- إنشاء الحساب لا يتم إلا بموافقة صاحب الشركة/مدير النظام من داخل التطبيق،
-- وطلب إعادة التعيين لا يغيّر كلمة المرور مباشرة؛ المالك يعيد التعيين بنفسه.

create table if not exists public.account_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('create','reset')),
  full_name text not null default '' check (length(full_name) <= 120),
  national_id text not null check (national_id ~ '^[12][0-9]{9}$'),
  requested_role text check (requested_role in ('supervisor','accountant','contractor')),
  job_title text not null default '' check (length(job_title) <= 100),
  phone text not null default '' check (length(phone) <= 30),
  note text not null default '' check (length(note) <= 500),
  target_user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','done')),
  created_at timestamptz not null default now(),
  processed_by uuid references public.profiles(id) on delete set null,
  processed_at timestamptz,
  check (kind <> 'create' or (length(trim(full_name)) > 0 and requested_role is not null))
);

-- طلب واحد معلّق لكل رقم هوية ونوع طلب، لمنع التكرار والإزعاج.
create unique index if not exists account_requests_one_pending
  on public.account_requests(national_id, kind)
  where status = 'pending';

alter table public.account_requests enable row level security;
revoke all on public.account_requests from anon, authenticated;
-- لا policies مباشرة عمدًا: الوصول عبر RPCs فقط.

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
    do update set full_name = excluded.full_name, requested_role = excluded.requested_role,
                  job_title = excluded.job_title, phone = excluded.phone, note = excluded.note;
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
      'national_id', r.national_id, 'requested_role', r.requested_role, 'job_title', r.job_title,
      'phone', r.phone, 'note', r.note, 'target_user_id', r.target_user_id,
      'status', r.status, 'created_at', r.created_at
    ) order by r.created_at desc)
    from public.account_requests r
    where r.status = 'pending'
  ), '[]'::jsonb);
end $$;

create or replace function public.process_account_request(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles;
  req public.account_requests;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role <> 'owner' then raise exception 'forbidden'; end if;
  if p_status not in ('approved','rejected','done') then raise exception 'invalid status'; end if;
  update public.account_requests
     set status = p_status, processed_by = me.id, processed_at = now()
   where id = p_id and status = 'pending'
  returning * into req;
  if req.id is null then raise exception 'request not found or already processed'; end if;
  insert into public.audit(actor, actor_id, action)
  values (me.name, me.id,
    case req.kind when 'create' then 'معالجة طلب إنشاء حساب: ' else 'معالجة طلب إعادة تعيين كلمة مرور: ' end
    || coalesce(nullif(req.full_name,''), req.national_id) || ' — ' || p_status);
end $$;

revoke all on function public.submit_account_request(text,text,text,text,text,text,text) from public;
revoke all on function public.list_account_requests() from public, anon;
revoke all on function public.process_account_request(uuid,text) from public, anon;
grant execute on function public.submit_account_request(text,text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.list_account_requests() to authenticated;
grant execute on function public.process_account_request(uuid,text) to authenticated;
