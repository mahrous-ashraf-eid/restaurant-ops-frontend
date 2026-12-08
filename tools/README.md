# أدوات الصيانة

## mark-demo.cjs — تعليم بيانات جلسات الاختبار

السكربت بيعلم صفوف اتسجلت وقت التجربة إنها «ديمو»، عشان الوضع المخفي في التطبيقات يستبعدها
من غير ما يلمس أي قيد حقيقي.

- دفتر الحسابات append-only (تريجر `journals_no_update` بيرفض أي UPDATE)، فالتعليم بيتكتب في
  جدول جانبي `demo_marks(tbl, row_id, marked_at, by)` — مش في الصفوف نفسها.
- الفلتر في الباك-إند: `coalesce(event_id,'') NOT LIKE 'seed-%' AND NOT EXISTS (SELECT 1 FROM demo_marks dm WHERE dm.tbl='journals' AND dm.row_id=j.id)`.
  الشرط التاني بيتفعّل بس لو جدول `demo_marks` موجود، فقاعدة من غير تعليم بتشتغل زي الأول بالظبط.
- الافتراضي **عرض بس**: بيطبع المرشحين وعددهم وما بيكتبش حاجة. التنفيذ بـ `--apply`.
- قبل أي كتابة بيعمل نسخة احتياطية لملفات القاعدة التلاتة (`db` و`-wal` و`-shm`) جنبها باسم
  `<db>.bak-<timestamp>`.
- التراجع: `--unmark` بنفس `--ids` أو `--where`.

### أوامر جاهزة (راجع العرض الأول قبل `--apply`)

```bash
# 1) الحسابات — القيود اللي جت من الكاشير/المخزن/التكاليف وملهاش علامة seed
node tools/mark-demo.cjs --db data/accounts.db --table journals \
  --where "coalesce(event_id,'')='' AND source IN ('cashier','warehouse','stock-cogs')" --list
# وبعد المراجعة: نفس الأمر + --apply

# 2) الكاشير — الأوردرات اللي اتكتبت من شاشة الكاشير في جلسة تجربة
node tools/mark-demo.cjs --db data/cashier.db --table orders --where "source='pos'" --list

# 3) المخزن — دفعات/حركات محددة بالـ id (شوف --list الأول)
node tools/mark-demo.cjs --db data/warehouse.db --table lots --ids 1,2,3 --list

# 4) التكاليف — مبيعات/حركات محددة بالـ id
node tools/mark-demo.cjs --db data/cost.db --table sales --ids 21,22,23 --list

# تراجع عن تعليم سابق
node tools/mark-demo.cjs --db data/accounts.db --table journals --ids 1,2,3 --unmark --apply
```

ملاحظة: كل تطبيق لازم يكون فيه نفس سطر `NOT EXISTS` في كوده عشان التعليم يفرق معاه.
دلوقتي متضاف في الحسابات (`realWhere()`) والكاشير (`dmOrders()` و`dm()` في `day-close.js`)
والمخزن (`dmSql()`) والتكاليف (`dmSql()`).
