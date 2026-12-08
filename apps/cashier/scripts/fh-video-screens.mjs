import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
if (!login.token) { console.log('LOGIN FAILED'); process.exit(1); }
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/v1-home.png' });
const shots = [
  ['كاشير', 'v2-pos'],
  ['الفواتير', 'v3-bills'],
  ['الطاولات', 'v4-tables'],
  ['المطبخ', 'v5-kitchen'],
  ['الدليفري', 'v6-delivery'],
  ['التقارير', 'v7-reports'],
  ['الورديات', 'v8-shifts'],
];
for (const [label, name] of shots) {
  let ok = false;
  for (const n of await page.$$('.nav-btn')) {
    const t = await n.evaluate(el => el.textContent || '');
    if (t.includes(label)) { await n.click(); ok = true; break; }
  }
  await new Promise(r => setTimeout(r, 1400));
  await page.screenshot({ path: `/downloads/${name}.png` });
  console.log(name, ok ? 'ok' : 'NAV NOT FOUND: ' + label);
}
await browser.close();
console.log('done');
