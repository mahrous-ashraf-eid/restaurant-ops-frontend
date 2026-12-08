#!/usr/bin/env node
// يولّد بلوك الترتيب جوه shared/fh-ui.css من shared/header-spec.json — المصدر الوحيد للترتيب.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'shared/header-spec.json'), 'utf8'));
const rules = spec.order.map((k, i) => {
  const sels = [];
  for (const c of spec.containers) for (const s of spec.selectors[k]) sels.push(c + ' > ' + s);
  return sels.join(', ') + '{order:' + i + '}';
});
const block = '/* header order — مولّد من shared/header-spec.json بواسطة scripts/header-spec-css.mjs؛ ممنوع التعديل اليدوي */\n' + rules.join('\n') + '\n';
const targets = [path.join(root, 'shared/fh-ui.css'), path.join(root, 'apps/cashier/public/fh-ui-cash.css'), path.join(root, 'apps/cashier/dist/fh-ui-cash.css')].filter((f) => fs.existsSync(f));
for (const p of targets) {
let css = fs.readFileSync(p, 'utf8');
const START = '/* === HEADER-ORDER:BEGIN === */', END = '/* === HEADER-ORDER:END === */';
const re = new RegExp(START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
css = re.test(css) ? css.replace(re, START + '\n' + block + END) : css + '\n' + START + '\n' + block + END + '\n';
fs.writeFileSync(p, css);
}
console.log('header order written from spec:', spec.order.join(' → '), '→', targets.length + ' ملف');
