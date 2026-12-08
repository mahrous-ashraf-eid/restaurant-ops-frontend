// v2.23: every icon name used in the page exists (no "—" fallback), and theme/language buttons sit in the header on desktop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const r = p => fs.readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');
test('كل الأيقونات المستخدمة موجودة (مفيش شرطة بديلة)', () => {
  const m = r('icons.js').match(/const ICON_PATHS = (\{.*\});/);
  const o = eval('(' + m[1] + ')');
  const h = r('index.html') + r('app.js');
  const names = new Set([...h.matchAll(/data-icon="([a-z-]+)"/g)].map(x => x[1]));
  for (const x of h.matchAll(/icon\('([a-z-]+)'/g)) names.add(x[1]);
  const missing = [...names].filter(n => !o[n]);
  assert.deepEqual(missing, []);
});
test('المود واللغة بيتنقلوا للهيدر على الديسكتوب بس', () => {
  const a = r('app.js');
  assert.ok(a.includes("matchMedia('(min-width: 721px)')") && a.includes('hdr.appendChild(ba)') && a.includes('brand.appendChild(ba)'));
});
