// v2.23: كل تبويب في شريط التنقل لازم له أيقونة (التلاتة: نسخة احتياطية، إعدادات التشغيل، الصلاحيات كانوا من غير)
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const tabs = [...app.match(/const TABS=\[(.*?)\];/s)[1].matchAll(/\['([a-z]+)'/g)].map(m => m[1]);
const icons = new Set([...app.match(/const ICONS=\{(.*?)\};\nconst icon=/s)[1].matchAll(/"([a-z-]+)": /g)].map(m => m[1]));
test('التبويبات اتقرت', () => assert.ok(tabs.length >= 18));
for (const t of tabs) test('أيقونة للتبويب ' + t, () => assert.ok(icons.has(t), 'مفيش أيقونة للتبويب ' + t));
