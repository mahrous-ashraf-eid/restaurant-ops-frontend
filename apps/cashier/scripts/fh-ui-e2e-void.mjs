import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const reqs = [];
page.on('request', r => { if (r.method() === 'POST') reqs.push((r.url().split('/api')[1] || '?') + ' :: ' + (r.headers()['content-type'] || '?')); });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await sleep(1500);
await page.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(n => (n.textContent || '').includes('الكاشير'))?.click(); });
await sleep(1800);
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').includes('معلقة'); })?.click(); });
await page.waitForSelector('.held-row', { timeout: 6000 });
await sleep(600);
await page.evaluate(() => document.querySelector('.held-row .cl-del')?.click());
await sleep(600);
await page.evaluate(() => document.querySelector('.held-row .cl-del')?.click());
await sleep(1500);
await page.screenshot({ path: '/downloads/ui-7-manager-prompt.png' });
// confirm the void reason first; the manager PIN pad opens after that
await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  [...m.querySelectorAll('button')].find(x => (x.textContent || '').includes('إلغاء الفاتورة'))?.click();
});
await sleep(1200);
for (const d of '2222') {
  await page.evaluate((d) => {
    const modals = [...document.querySelectorAll('.modal')];
    const m = modals[modals.length - 1];
    [...m.querySelectorAll('button')].find(x => (x.textContent || '').trim() === d)?.click();
  }, d);
  await sleep(300);
}
await sleep(2500);
await page.screenshot({ path: '/downloads/ui-8-voided.png' });
console.log('POSTS:\n' + reqs.join('\n'));
const voided = reqs.some(r => r.includes('/void'));
console.log('VOID POSTED: ' + voided);
if (!voided) process.exit(1);
await browser.close();
console.log('done');
