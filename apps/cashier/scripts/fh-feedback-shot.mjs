import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
async function loginAs(username, password) {
  const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password, branch: 'b1' }) })).json();
  await page.goto(B, { waitUntil: 'networkidle0' });
  await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
  await page.reload({ waitUntil: 'networkidle0' });
  await new Promise(r => setTimeout(r, 1200));
}
await loginAs('cashier', 'demo-cashier-123');
const btns = await page.$$('button');
for (const b of btns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('بلّغ عن مشكلة')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 600));
await page.type('textarea', 'بلاغ تجريبي: الطابعة بتأخر في أول الوردية');
await new Promise(r => setTimeout(r, 300));
await page.screenshot({ path: 'shots/p30-feedback-modal.png' });
// close modal
await page.keyboard.press('Escape');
await loginAs('manager', 'demo-manager-123');
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('الإعدادات')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await page.evaluate(() => {
  const h = Array.from(document.querySelectorAll('h3')).find(x => x.textContent.includes('بلاغات المشاكل'));
  if (h) h.scrollIntoView({ block: 'center' });
});
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: 'shots/p30b-feedback-list.png' });
await browser.close();
console.log('done');
