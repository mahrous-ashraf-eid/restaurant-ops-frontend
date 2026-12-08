import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const j = (r) => r.json();
const post = (p, body, tok) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) }).then(j);

// --- setup: cashier token + a held order ---
const login = await post('/api/auth/login', { username: 'general-manager', pin: '1111', branch: 'b1' });
const tok = login.token;
const prods = await fetch(B + '/api/products', { headers: { Authorization: 'Bearer ' + tok } }).then(j);
const prod = prods.find(p => p.price > 0 && !p.daily_price);
const held = await post('/api/orders', { order_type: 'takeaway', items: [{ product_id: prod.id, qty: 1 }] }, tok);
console.log('held order:', held.receipt_no, held.status);

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

// --- part 1: void with optional reason ---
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
await sleep(500);
await page.evaluate(() => document.querySelector('.held-row .cl-del')?.click());
await sleep(1200);
// reason modal should be topmost with an input
const hasReasonInput = await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  return !!m && !!m.querySelector('input');
});
console.log('reason modal with input:', hasReasonInput);
await page.screenshot({ path: '/downloads/ui-9-void-reason.png' });
await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  const inp = m.querySelector('input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inp, 'العميل غيّر رأيه');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(400);
await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  [...m.querySelectorAll('button')].find(b => (b.textContent || '').includes('إلغاء الفاتورة'))?.click();
});
await sleep(1200);
const pinVisible = await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  return !!m && (m.textContent || '').includes('2222') === false && !!m.querySelector('button');
});
console.log('manager pin modal shown:', pinVisible);
await page.screenshot({ path: '/downloads/ui-10-pin-after-reason.png' });
for (const d of '2222') {
  await page.evaluate((d) => {
    const modals = [...document.querySelectorAll('.modal')];
    const m = modals[modals.length - 1];
    [...m.querySelectorAll('button')].find(x => (x.textContent || '').trim() === d)?.click();
  }, d);
  await sleep(300);
}
await sleep(2500);
await page.screenshot({ path: '/downloads/ui-11-voided-reason.png' });

// --- part 2: manager nav hides inventory/purchases ---
const mgr = await post('/api/auth/login', { username: 'manager', password: 'demo-manager-123', branch: 'b1' });
if (!mgr.token) { console.log('manager login FAILED', JSON.stringify(mgr).slice(0, 120)); process.exit(1); }
await page.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); }, mgr);
await page.reload({ waitUntil: 'networkidle0' });
await sleep(1800);
const navText = await page.evaluate(() => [...document.querySelectorAll('.nav-btn')].map(n => (n.textContent || '').trim()).join(' | '));
console.log('NAV:', navText);
console.log('nav hides inventory:', !navText.includes('المخزون'), '| hides purchases:', !navText.includes('المشتريات'));
await page.screenshot({ path: '/downloads/ui-12-nav-hidden.png' });

// --- part 3: receipt in Bills has no branch code ---
await page.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(n => (n.textContent || '').includes('الفواتير'))?.click(); });
await sleep(2000);
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === 'عرض')?.click(); });
await sleep(1500);
const receiptText = await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  return m ? (m.textContent || '') : '';
});
console.log('receipt has no (b1) code:', !receiptText.includes('(b1)'));
console.log('receipt shows branch name:', receiptText.includes('فرع ١'));
await page.screenshot({ path: '/downloads/ui-13-receipt-plain.png' });
await browser.close();
console.log('done');
