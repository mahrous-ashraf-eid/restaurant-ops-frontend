import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
// login as CASHIER (PIN user id 2)
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
for (const n of await page.$$('.nav-btn')) { const t = await n.evaluate(el => el.textContent || ''); if (t.includes('الكاشير')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
// open held orders modal (المعلقة button)
for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent || ''); if (t.includes('معلقة')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: '/downloads/sec-1-held.png' });
// click the held order -> manager prompt
for (const b of await page.$$('.held-row')) { await b.click(); break; }
await new Promise(r => setTimeout(r, 1200));
await page.screenshot({ path: '/downloads/sec-2-manager-prompt.png' });
// enter WRONG pin once -> error state
for (const d of ['9', '9', '9', '9']) {
  for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent.trim()); if (t === d) { await b.click(); break; } }
  await new Promise(r => setTimeout(r, 200));
}
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/sec-3-wrong-pin.png' });
// correct PIN 2222 -> approved, order loads in cart
for (const d of ['2', '2', '2', '2']) {
  for (const b of await page.$$('button')) { const t = await b.evaluate(el => el.textContent.trim()); if (t === d) { await b.click(); break; } }
  await new Promise(r => setTimeout(r, 200));
}
await new Promise(r => setTimeout(r, 2500));
await page.screenshot({ path: '/downloads/sec-4-approved-cart.png' });
await browser.close();
console.log('done');
