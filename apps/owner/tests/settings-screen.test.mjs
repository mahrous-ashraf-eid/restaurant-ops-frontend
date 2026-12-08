// v2.21: شاشة الإعدادات الجديدة: كل إعداد في السيرفر له اسم ووحدة ومجموعة في الشاشة، ومفيش إعداد ظاهر بدون وحدة. قراءة ملفات بس، مفيش سيرفر.
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'; import test from 'node:test';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const srv = fs.readFileSync(path.join(root, 'server.js'), 'utf8'), app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const defs = srv.slice(srv.indexOf('const SETTING_DEFS = {'), srv.indexOf('function setting(k)'));
const keys = [...defs.matchAll(/^\s*(?:|.*?\s)(\w+): \[/gm)].map(m => m[1]).concat([...defs.matchAll(/\s(\w+): \[[\d.e]+, /g)].map(m => m[1]));
const serverKeys = [...new Set([...defs.matchAll(/(\w+): \[[\d.e]+, [\d.e]+, [\d.e]+,/g)].map(m => m[1]))];
const screen = app.slice(app.indexOf('const META = {'), app.indexOf('  auditlog: {'));
test('كل إعداد في السيرفر له اسم ووحدة ومجموعة في الشاشة', () => {
  assert.ok(serverKeys.length >= 12, 'لقيت ' + serverKeys.length);
  for (const k of serverKeys) { assert.ok(new RegExp(`\\b${k}: \\['[^']+', '[^']+', '(%|وحدة|جنيه|محاولة|دقيقة|ساعة)'\\]`).test(screen), 'META ناقصة: ' + k); assert.ok(new RegExp(`\\['${k}'|, '${k}'`).test(screen.slice(screen.indexOf('const GROUPS'))), 'مجموعة ناقصة: ' + k); }
});
test('الشاشة بتعرض الوحدة جوه الحقل ومفيش JSON ولا حفظ مع وجود خطأ', () => {
  assert.ok(screen.includes('class="sx-u"')); assert.ok(screen.includes("disabled = !dirty || bad > 0"));
  assert.ok(!/JSON\.stringify\(body\)[^\n]*sx-/.test(screen));
});
