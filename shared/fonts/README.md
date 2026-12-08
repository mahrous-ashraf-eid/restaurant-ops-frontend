# خطوط عربي جاهزة (مش متطبقة على أي تطبيق)

كل الخطوط هنا مفتوحة برخصة **SIL Open Font License 1.1** (ملف `OFL.txt` في مجلد كل خط)،
ونازلة من Google Fonts بصيغة **woff2** (المقطع العربي بس) عشان تشتغل من غير إنترنت.

| المجلد | الخط | الملفات | ملاحظة |
|---|---|---|---|
| `cairo/` | Cairo | `cairo-var.woff2` | خط متغير ٤٠٠–٧٠٠، نفس الخط المستخدم حاليًا في التصميم (بيتحمّل من الإنترنت دلوقتي) |
| `tajawal/` | Tajawal | `tajawal-400.woff2`, `tajawal-700.woff2` | هندسي مرتب، حروف واضحة في الأرقام |
| `almarai/` | Almarai | `almarai-400.woff2`, `almarai-700.woff2` | دائري ودود، قراية مريحة في النصوص الطويلة |
| `ibmplexsansarabic/` | IBM Plex Sans Arabic | `…-400.woff2`, `…-700.woff2` | محايد رسمي، مناسب لجداول وأرقام كتير |
| `notokufiarabic/` | Noto Kufi Arabic | `…-var.woff2` | كوفي، ثقيل شوية، أحسن للعناوين |
| `readexpro/` | Readex Pro | `…-var.woff2` | واسع وواضح، مصمم أصلًا للشاشات الصغيرة |
| `rubik/` | Rubik | `…-var.woff2` | عصري مدوّر، عربي + لاتيني بنفس الروح |

## طريقة الاستخدام لما يتم اختيار خط
1. انسخ مجلد الخط من هنا لأي تطبيق (أو اربطه من `shared/fonts/` لو التطبيق بيخدم `shared`).
2. ضيف في CSS:
   ```css
   @font-face{font-family:'Cairo';src:url('/shared/fonts/cairo/cairo-var.woff2') format('woff2');font-weight:400 700;font-display:swap}
   body{font-family:'Cairo',-apple-system,"Segoe UI",Tahoma,Arial,sans-serif}
   ```
3. شيل لينكات Google Fonts من صفحات التطبيقات اللي بتستخدمها (`apps/accounts/public/index.html`، `apps/taqum/public/index.html`) عشان مفيش اعتماد على النت.

مفيش أي تطبيق بيستخدم الملفات دي لحد الآن — مجرد مكتبة جاهزة.
