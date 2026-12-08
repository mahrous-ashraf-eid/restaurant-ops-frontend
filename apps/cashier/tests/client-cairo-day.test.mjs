// يوم التقارير وأسماء ملفات التصدير في الواجهة لازم تكون بيوم القاهرة مش UTC.
// الساعة مجمّدة 2026-12-02T22:30Z = 00:30 يوم 3 ديسمبر بالقاهرة. تشغيل: node tests/client-cairo-day.test.mjs  (SRC_DIR=مسار src بديل للمقارنة)
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.SRC_DIR || path.join(ROOT, 'src');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const bad = walk(SRC).filter(f => /\.(jsx?|mjs)$/.test(f) && !/cairoDay\.js$/.test(f) && /toISOString\(\)\.slice\(0, ?(10|7)\)/.test(fs.readFileSync(f, 'utf8')));
ok('no UTC day/month slice left in src', bad.length === 0, bad.map(f => path.relative(SRC, f)));
const cd = path.join(SRC, 'cairoDay.js');
ok('cairoDay helper exists', fs.existsSync(cd));
if (fs.existsSync(cd)) {
  const R = Date; let T = Date.parse('2026-12-02T22:30:00Z');
  globalThis.Date = class extends R { constructor(...a) { if (a.length === 0) super(T); else super(...a); } static now() { return T; } };
  const { cairoDay } = await import(pathToFileURL(cd).href);
  ok('today at 00:30 Cairo = 2026-12-03 (UTC says 12-02)', cairoDay() === '2026-12-03', cairoDay());
  ok('yesterday = 2026-12-02', cairoDay(1) === '2026-12-02', cairoDay(1));
  ok('last30 start = 2026-11-04', cairoDay(29) === '2026-11-04', cairoDay(29));
  globalThis.Date = R;
}
const dist = path.join(ROOT, 'dist', 'assets'); const js = fs.existsSync(dist) ? fs.readdirSync(dist).filter(f => f.endsWith('.js')) : [];
if (js.length && !process.env.SRC_DIR) ok('built bundle has no UTC day slice', !js.some(f => /\.toISOString\(\)\.slice\(0, ?10\)/.test(fs.readFileSync(path.join(dist, f), 'utf8').replace(/Date\.UTC\([^)]*\)\)\.toISOString\(\)\.slice\(0, ?10\)/g, ''))));
console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
