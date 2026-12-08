// POST /api/settings refuses bad numbers and changes nothing; good values save. Throwaway DB, port 4814.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-sv-')), 't.db');
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const B = 'http://127.0.0.1:4814';
(async () => {
  const p = spawn('node', ['--no-warnings', 'server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '4814', ACC_DB: db, ACC_OWNER_PASSWORD: 'acc-test-pass-1' }, stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 2000));
  const lg = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'acc-test-pass-1' }) });
  const h = { cookie: (lg.headers.get('set-cookie') || '').split(';')[0], 'content-type': 'application/json', 'x-requested-with': 'ledger' };
  const post = (b) => fetch(B + '/api/settings', { method: 'POST', headers: h, body: JSON.stringify(b) });
  const get = async () => JSON.stringify(await (await fetch(B + '/api/settings', { headers: h })).json());
  const before = await get();
  for (const b of [{ vat_rate: '-100' }, { vat_rate: 'abc' }, { vat_rate: 999 }, { si_employee_rate: -1 }, { si_employer_rate: '99' }, { company_name: { a: 1 } }, { vat_included: 'maybe' }, { company_name: 'ok', vat_rate: '-100' }])
    { const r = await post(b); ok('refused ' + JSON.stringify(b) + ' got ' + r.status, r.status === 400); }
  ok('nothing changed', (await get()) === before);
  ok('good values save', (await post({ company_name: 'نور البحر', vat_rate: '14', vat_included: '0' })).status === 200 && JSON.parse(await get()).vat_included === '0');
  p.kill(); fs.rmSync(path.dirname(db), { recursive: true, force: true });
  console.log(pass + ' pass ' + fail + ' fail'); process.exit(fail ? 1 : 0);
})();
