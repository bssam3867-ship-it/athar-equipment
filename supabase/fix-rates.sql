-- تصحيح أسعار متفق عليها مع بسام (2026-12-22):
-- كرين أبو بدر 450 ر.س/يوم، رصاصة 360 ر.س/يوم (45/ساعة)،
-- ساطحة عادل المحجوب 100 ر.س/ساعة (5 ساعات = 500).
-- اليوم = 8 ساعات، والساعات الجزئية تتحسب تناسبيًا.
-- بعد تشغيل الملف ده شغّل fix-remove-vat.sql (المحدّث) عشان القيود
-- الأسبوعية تتجدد بالحساب التناسبي ومن غير ضريبة.

-- كرين (أبو بدر): 450/يوم
update public.equipment
   set daily_rate = 450, unit_rate = 450, billing_unit = 'day', overtime_rate = 450.0/8
 where name like '%كرين%';

update public.logs l
   set daily_rate = 450, unit_rate = 450, billing_unit = 'day', overtime_rate = 450.0/8
  from public.equipment e
 where e.id = l.equipment_id and e.name like '%كرين%';

-- رصاصة: 360/يوم = 45/ساعة
update public.equipment
   set daily_rate = 360, unit_rate = 360, billing_unit = 'day', overtime_rate = 45
 where name like '%رصاصة%';

update public.logs l
   set daily_rate = 360, unit_rate = 360, billing_unit = 'day', overtime_rate = 45
  from public.equipment e
 where e.id = l.equipment_id and e.name like '%رصاصة%';

-- ساطحة عادل المحجوب: 100/ساعة (5 ساعات = 500)
update public.equipment e
   set daily_rate = 800, unit_rate = 100, billing_unit = 'hour', overtime_rate = 100
  from public.owners o
 where o.id = e.owner_id
   and o.name like '%عادل%'
   and (e.name like '%ساطحة%' or e.name like '%سطحة%');

update public.logs l
   set daily_rate = 800, unit_rate = 100, billing_unit = 'hour', overtime_rate = 100
  from public.equipment e
  join public.owners o on o.id = e.owner_id
 where e.id = l.equipment_id
   and o.name like '%عادل%'
   and (e.name like '%ساطحة%' or e.name like '%سطحة%');

-- تأكيد: الضريبة صفر والإجمالي = مبلغ اليوميات فقط
update public.supplier_weekly_entries set vat_amount = 0, total_amount = subtotal;
