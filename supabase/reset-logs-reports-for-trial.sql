-- تصفير اليوميات والتقارير فقط قبل التجربة الفعلية.
-- يحذف: يوميات المعدات + القيود الأسبوعية التلقائية + التقارير الأسبوعية المحفوظة.
-- لا يحذف ولا يغيّر: الحسابات، المعدات، الموردين/أصحاب المعدات، المشاريع/المواقع،
-- السائقين، المركبات، المخالفات، الصلاحيات، أو إعدادات الشركة.
-- شغّله مرة واحدة في Supabase SQL Editor لمشروع athar-equipment عندما تكون جاهزًا للبدء الفعلي.
-- ملاحظة: بعد أول فتح للتطبيق قد ينشئ النظام قيد الأسبوع الحالي تلقائيًا لكل مورد بقيمة صفر
-- إذا لم توجد يوميات معتمدة؛ هذا قيد جديد فارغ وليس بيانات قديمة.

begin;

-- عدّ قبل التصفير للمراجعة في نتيجة الاستعلام.
select
  'before' as stage,
  (select count(*) from public.logs) as logs_count,
  (select count(*) from public.profiles) as accounts_count,
  (select count(*) from public.equipment) as equipment_count,
  (select count(*) from public.owners) as suppliers_count,
  (select count(*) from public.sites) as projects_count;

-- حذف اليوميات أولًا؛ محفزات القيود الأسبوعية ستعيد حسابها وتلغي القيود التاريخية.
delete from public.logs;

-- حذف أرشيف التقارير الأسبوعية والقيود الأسبوعية إن كانت جداولها موجودة.
do $$
begin
  if to_regclass('public.weekly_reports') is not null then
    execute 'delete from public.weekly_reports';
  end if;
  if to_regclass('public.supplier_weekly_entries') is not null then
    execute 'delete from public.supplier_weekly_entries';
  end if;
end $$;

-- عدّ بعد التصفير للتأكد أن الأساسيات ما زالت موجودة.
select
  'after' as stage,
  (select count(*) from public.logs) as logs_count,
  (select count(*) from public.profiles) as accounts_count,
  (select count(*) from public.equipment) as equipment_count,
  (select count(*) from public.owners) as suppliers_count,
  (select count(*) from public.sites) as projects_count;

commit;
