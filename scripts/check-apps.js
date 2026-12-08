// فحص سريع: التطبيقات الستة بترد صفحة فعلية ولا لأ (v2.71).
// «اللانشر قال جاهز» مش كفاية — الكاشير كان بيقول جاهز وهو واقع.
// الاستخدام: npm run check:apps   (والمنظومة شغالة)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = process.env.FH_DATA || path.join(ROOT, 'data');
const APPS = [['لوحة المالك', 4600, '/'], ['الكاشير', 4601, '/'], ['المخزن', 4602, '/'], ['التكاليف', 4603, '/'], ['الحسابات', 4604, '/'], ['تطبيق المالك', 4605, '/'], ['طقم', 4606, '/']];

let pw = '';
try { pw = (fs.readFileSync(path.join(DATA, '.secrets'), 'utf8').match(/^PWD=(.*)$/m) || [])[1] || ''; } catch (e) {}

let ck = '';
if (pw) {
  try {
    const lg = await fetch('http://localhost:4600/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: pw }) });
    ck = 'fh_sso=' + ((lg.headers.get('set-cookie') || '').match(/fh_sso=([^;]+)/) || [])[1];
  } catch (e) {}
}

// v3.91: مفيش جلسة = الدخول فشل. على تثبيت جديد الحساب بيطلب تغيير كلمة السر الأول،
// فالنتيجة كلها 401 ومش عيب في التطبيقات. بنقول السبب بدل ما نطبع 6 FAIL.
if (!ck) console.log('مفيش جلسة: الدخول بحساب owner ماعادش. لو ده تثبيت جديد، غيّر كلمة السر من http://127.0.0.1:4600 الأول وبعدها شغّل الأمر تاني.');

let bad = 0;
for (const [name, port, p] of APPS) {
  let line = '';
  try {
    const r = await fetch('http://127.0.0.1:' + port + p, { headers: ck ? { cookie: ck } : {}, redirect: 'follow' });
    const t = await r.text();
    const html = /<!doctype|<html/i.test(t);
    const err = /Internal Server Error|Cannot GET|ERR_/i.test(t);
    const good = r.status === 200 && html && !err && t.length > 300;
    if (!good) bad++;
    line = (good ? '  OK ' : '  FAIL ') + name + ' (' + port + ') → ' + r.status + ' · ' + t.length + ' حرف' + (html ? ' · صفحة' : ' · مش صفحة');
  } catch (e) {
    bad++;
    line = '  FAIL ' + name + ' (' + port + ') → ' + e.message;
  }
  console.log(line);
}
console.log(bad ? '\n' + bad + ' تطبيق مش بيرد صفحة' : '\nالستة كلهم بيردوا صفحة');
process.exit(bad ? 1 : 0);
