import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
await page.goto(B, { waitUntil: 'networkidle0' });
await sleep(1500);
await page.evaluate(() => { [...document.querySelectorAll('button, [class*=card]')].find(b => (b.textContent || '').includes('كاشير (تجريبي)'))?.click(); });
await sleep(800);
for (const d of '1111') { await page.evaluate((d) => { [...document.querySelectorAll('button')].find(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (b.textContent || '').trim() === d; })?.click(); }, d); await sleep(220); }
await sleep(2500);
const onHome = await page.evaluate(() => document.body.textContent.includes('الرئيسية') && document.body.textContent.includes('طلب جديد'));
console.log('login via page:', onHome ? 'OK' : 'FAIL');
await browser.close();
