import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4600';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', password: 'demo-manager-123', branch: 'b1' }) })).json();
await page.goto(B, { waitUntil: 'networkidle0' });
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
const navs = await page.$$('.nav-btn');
for (const n of navs) { const txt = await n.evaluate(el => el.textContent || ''); if (txt.includes('المخزون')) { await n.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
const btns = await page.$$('button');
for (const b of btns) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('استيراد CSV')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 800));
const input = await page.$('input[type=file]');
await input.uploadFile('/tmp/fh-test-import.csv');
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: 'shots/p27-import-preview.png' });
// confirm the import, then show the undo button
const btns2 = await page.$$('button');
for (const b of btns2) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('استيراد (')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: 'shots/p27b-import-done.png' });
// undo it so the demo DB stays clean
const btns3 = await page.$$('button');
for (const b of btns3) { const txt = await b.evaluate(el => el.textContent || ''); if (txt.includes('تراجع عن الاستيراد')) { await b.click(); break; } }
await new Promise(r => setTimeout(r, 1500));
await browser.close();
console.log('done');
