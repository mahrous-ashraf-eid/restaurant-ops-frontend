// شهر «كشف الحضور/الراتب» في الواجهة لازم يكون شهر القاهرة مش UTC. ساعة مجمّدة 2026-11-30T22:30Z = 00:30 يوم 1 ديسمبر بالقاهرة.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
const src = fs.readFileSync(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'app.js'), 'utf8');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { c ? pass++ : (fail++, console.log('FAIL', n, x)); };
ok('no UTC month slice left in the client', !/toISOString\(\)\.slice\(0, ?7\)/.test(src));
const m = src.match(/^const cairoMonth = .*$/m);
ok('cairoMonth helper exists', !!m);
if (m) {
  const T = Date.parse('2026-11-30T22:30:00Z'); const R = Date;
  class D extends R { constructor(...a) { if (a.length === 0) super(T); else super(...a); } static now() { return T; } }
  const ctx = { Intl, Date: D }; vm.createContext(ctx);
  const v = vm.runInContext(m[0].replace(/^const /, 'var ') + '\n;cairoMonth()', ctx);
  ok('cairoMonth at 00:30 on 1 Dec Cairo = 2026-12 (UTC would say 2026-11)', v === '2026-12', v);
}
console.log(pass + ' ناجح من ' + (pass + fail)); process.exit(fail ? 1 : 0);
