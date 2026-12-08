# لوجو «نور البحر» — مكان واحد للتبديل

## القاعدة المعتمدة (اتأكدت مع العميل)
| الوضع | اللوجو |
|---|---|
| الفاتح | البادج الأخضر على أبيض |
| المتوسط | البادج الأخضر على أبيض (نفس الفاتح) |
| الغامق | الشعار الدهبي (الأسمر على أصفر) |

## لما العميل يبعت نسختين
حطّهم هنا بالأسماء دي بالظبط:
- `shared/brand/logo-light.png` — الأخضر
- `shared/brand/logo-gold.png` — الدهبي

وبعدها من جذر المشروع: `node shared/brand/sync-brand.cjs`
بينسخهم على ١٣ مسار في التطبيقات السبعة ويطبع كل مسار اتغيّر. بعد النسخ أعد بناء الكاشير وحدّث نسخ الـservice worker.

## المسارات
فاتح/متوسط: `kit/logo.png` · `apps/accounts/public/logo.png` · `apps/warehouse/public/logo.png` · `apps/owner/public/logo.png` · `apps/cashier/public/logo.png` · `apps/cost/frontend/logo.png`
غامق: `kit/logo-gold.png` · `apps/accounts/public/logo-dark.png` · `apps/warehouse/public/logo-dark.png` · `apps/owner/public/logo-dark.png` · `apps/cashier/public/logo-night.png` · `apps/cost/frontend/brand/logo-dark.png` · `apps/taqum/public/icons/logo-night.png`

## أرشيف (مش مستخدم في أي شاشة)
`shared/brand/logo-white-archive.png` · `apps/cost/frontend/brand/logo-white.png` · `apps/cashier/public/logo-gold.png`
