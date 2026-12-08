import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const reqs = [];
page.on('request', r => { if (r.method() === 'POST') reqs.push((r.url().split('/api')[1] || '?') + ' :: ' + (r.headers()['content-type'] || '?')); });
const click = async (frag, scope = '') => {
  const ok = await page.evaluate((frag, scope) => {
    const els = [...document.querySelectorAll((scope || 'body') + ' button')];
    const b = els.find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (e.textContent || '').includes(frag); });
    if (b) { b.click(); return true; }
    return false;
  }, frag, scope);
  if (!ok) throw new Error('button not found: ' + frag);
};
const dumpButtons = () => page.evaluate(() => [...document.querySelectorAll('button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0; }).map(b => (b.textContent || '').trim().slice(0, 30)).join(' | '));
// 1) PIN login via the real page
await page.goto(B, { waitUntil: 'networkidle0' });
await sleep(1500);
await click('كاشير (تجريبي)');
await sleep(800);
for (const d of '1111') { await click(d); await sleep(220); }
await sleep(2500);
await page.screenshot({ path: '/downloads/ui-2-after-login.png' });
console.log('HOME BTNS:', await dumpButtons());
// 2) open shift via UI (skip if one is already open)
const needsShift = await page.evaluate(() => [...document.querySelectorAll('button')].some(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').includes('فتح وردية'); }));
if (needsShift) {
  await click('فتح وردية');
  await page.waitForSelector('.modal', { timeout: 6000 });
  await sleep(800);
  await click('فتح وردية', '.modal');
  await sleep(1800);
  await page.screenshot({ path: '/downloads/ui-4-shift-open.png' });
  console.log('shift opened via UI');
} else console.log('shift already open');
// 3) full sale via UI
await page.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(n => (n.textContent || '').includes('الكاشير'))?.click(); });
await sleep(1800);
await page.evaluate(() => document.querySelector('.product-tile')?.click());
await sleep(800);
await click('دفع ·');
await page.waitForSelector('.modal', { timeout: 6000 });
await sleep(800);
await page.screenshot({ path: '/downloads/ui-5-pay-modal.png' });
await click('تأكيد الدفع', '.modal');
await sleep(2500);
await page.screenshot({ path: '/downloads/ui-6-receipt.png' });
console.log('AFTER PAY:', await dumpButtons());
try { await click('طلب جديد', '.modal'); await sleep(900); } catch { }
// 4) manager-approved void of a held order via UI (reason first, then PIN pad)
await page.evaluate(() => { [...document.querySelectorAll('.nav-btn')].find(n => (n.textContent || '').includes('الكاشير'))?.click(); });
await sleep(1800);
// hold a fresh order so there is something to void
await page.evaluate(() => document.querySelector('.product-tile')?.click());
await sleep(700);
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').trim() === 'تعليق'; })?.click(); });
await sleep(800);
// second click on the same button confirms the hold (note stays empty)
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').trim() === 'تعليق'; })?.click(); });
await sleep(1500);
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').includes('معلقة'); })?.click(); });
await page.waitForSelector('.held-row', { timeout: 6000 });
await sleep(600);
await page.evaluate(() => document.querySelector('.held-row .cl-del')?.click());
await sleep(600);
await page.evaluate(() => document.querySelector('.held-row .cl-del')?.click());
await sleep(1500);
await page.screenshot({ path: '/downloads/ui-7-manager-prompt.png' });
await page.evaluate(() => {
  const modals = [...document.querySelectorAll('.modal')];
  const m = modals[modals.length - 1];
  [...m.querySelectorAll('button')].find(x => (x.textContent || '').includes('إلغاء الفاتورة'))?.click();
});
await sleep(1200);
for (const d of '2222') { await click(d, '.modal'); await sleep(300); }
await sleep(2500);
await page.screenshot({ path: '/downloads/ui-8-voided.png' });
console.log('POSTS:\n' + reqs.join('\n'));
if (!reqs.some(r => r.includes('/void'))) { console.log('VOID POSTED: false'); process.exit(1); }
console.log('VOID POSTED: true');
await browser.close();
console.log('done');
