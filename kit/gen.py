import sys
src=open('../mkhub.py').read()
ns={}
exec(src.split("def ic(")[0],ns)
I=ns['I']
sprite=''.join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v}</symbol>' for k,v in I.items())
def u(n):return f'<svg class="i"><use href="#i-{n}"/></svg>'
CUR=' aria-current="page"'
items=[('home','الرئيسية'),('pos','الكاشير'),('box','المخزن'),('cost','التكاليف'),('book','الحسابات'),('team','طاقم')]
nav=''.join('<a href="#"%s>%s<span>%s</span></a>'%(CUR if i==0 else '',u(n),t) for i,(n,t) in enumerate(items))
html='''<!doctype html>
<html lang="ar" dir="rtl" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نور البحر · نموذج الهيكل والمكونات</title>
<link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="base.css"></head><body>
<svg width="0" height="0" style="position:absolute">@SPRITE@</svg>
<div class="shell">
<aside class="side">
 <img class="logo" src="logo-white.png" alt="نور البحر">
 <div class="tg">
  <div class="seg" role="group" aria-label="المظهر"><button data-theme-btn="light" aria-label="فاتح">@sun@</button><button data-theme-btn="dark" aria-label="داكن">@moon@</button></div>
  <div class="seg" role="group" aria-label="اللغة"><button data-lang-btn="ar">عربي</button><button data-lang-btn="en">EN</button></div>
 </div>
 <nav class="nav">@NAV@</nav>
</aside>
<div class="main">
 <header class="topbar">
  <h1>أهلا بك<small>الخميس 3 ديسمبر · كل الفروع</small></h1>
  <div class="menu-items">
   <button class="btn hide-narrow">اليوم ▾</button><button class="btn hide-narrow">كل الفروع ▾</button>
   <div class="kebab"><button class="btn icon" aria-label="المزيد">@dots@</button>
    <div class="pop"><a href="#" data-theme-btn="gold">@spark@الثيم الذهبي</a><a href="#">@cal@الفترة</a><a href="#">@shop@الفروع</a></div></div>
  </div>
 </header>
 <section class="kpis">
  <div class="kpi"><div class="h"><span>مبيعات اليوم</span><span class="ico">@pos@</span></div><b class="num">48,250</b><span class="d up">▲ 12% عن أمس · ج.م</span></div>
  <div class="kpi"><div class="h"><span>أصناف ناقصة</span><span class="ico">@box@</span></div><b class="num">17</b><span class="d dn">▼ تحتاج طلب شراء</span></div>
  <div class="kpi"><div class="h"><span>تكلفة العمالة</span><span class="ico">@team@</span></div><b class="num">22%</b><span class="d">من المبيعات</span></div>
 </section>
 <section class="card"><h3>المبيعات بالساعة (ج.م)</h3><div class="bars-chart"><div class="b" style="height:20%"></div><div class="b" style="height:35%"></div><div class="b" style="height:55%"></div><div class="b peak" style="height:92%"></div><div class="b" style="height:78%"></div><div class="b" style="height:48%"></div></div></section>
 <section class="table-wrap">
  <div class="filters"><input class="btn" style="width:220px;text-align:start" placeholder="بحث عن صنف"><button class="btn">القسم ▾</button><button class="btn primary" data-open="m1">@box@ استلام بضاعة</button></div>
  <table class="dense"><thead><tr><th style="width:40px"><input type="checkbox" data-all aria-label="تحديد الكل"></th><th>الصنف</th><th class="num">الرصيد (كجم)</th><th>الحالة</th></tr></thead><tbody>
   <tr><td><input type="checkbox"></td><td>دنيس</td><td class="num">12</td><td><span class="chip bad">ناقص</span></td></tr>
   <tr><td><input type="checkbox"></td><td>جمبري جامبو</td><td class="num">28</td><td><span class="chip warn">قارب على النفاد</span></td></tr>
   <tr><td><input type="checkbox"></td><td>سي باس</td><td class="num">64</td><td><span class="chip">كافي</span></td></tr></tbody></table>
  <div class="bulk"><b><span data-count>0</span> محدد</b><button class="btn green">اطلب شراء</button><button class="btn">اطبع</button></div>
 </section>
 <section class="card"><h3>إضافة صنف</h3><form class="form">
  <div class="field"><label>اسم الصنف</label><input value="دنيس"></div>
  <div class="field err"><label>الكمية</label><input value=""><span class="hint">الكمية مطلوبة</span></div>
  <div class="field"><label>ملاحظات</label><textarea></textarea></div>
  <div class="form-actions"><button type="button" class="btn primary big">حفظ</button><button type="button" class="btn big">إلغاء</button></div></form></section>
 <section class="card"><div class="empty"><div class="ico">@box@</div><h3>مفيش أصناف لسه</h3><p>ضيف أول صنف عشان يظهر هنا.</p><button class="btn primary">إضافة صنف</button></div></section>
</div></div>
<button class="fab" aria-label="المساعد">@spark@</button>
<div class="modal-bg" id="m1"><div class="modal"><h2>استلام بضاعة</h2><p>هيتسجل الاستلام في المخزن والحسابات.</p><div class="acts"><button class="btn primary" data-close>تأكيد</button><button class="btn" data-close>إلغاء</button></div></div></div>
<script src="shell.js"></script></body></html>'''
html=html.replace('@SPRITE@',sprite).replace('@NAV@',nav)
for k in I: html=html.replace('@%s@'%k,u(k))
open('shell.html','w',encoding='utf8').write(html)
