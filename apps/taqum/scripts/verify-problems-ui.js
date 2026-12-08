'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('console: ' + m.text()); });
  // employee files a report
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-emp-sara');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.click('#problemBtn');
  await new Promise(r => setTimeout(r, 500));
  await page.select('#pb_sev', 'bug');
  await page.type('#pb_msg', 'شاشة البصمة بتعلّق لو الكود اتكتب غلط مرتين ورا بعض (بلاغ تجريبي)');
  await page.click('#pb_send');
  await new Promise(r => setTimeout(r, 800));
  // owner triages from settings
  await page.evaluate(() => { location.hash = ''; });
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0' });
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }).then(() => location.reload()));
  await new Promise(r => setTimeout(r, 1200));
  await page.type('input[name=username]', 'demo-owner');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 400));
  const skip2 = await page.$('.tour-card [data-x=skip]');
  if (skip2) { await skip2.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate(() => { location.hash = '#/settings'; });
  await new Promise(r => setTimeout(r, 1500));
  await page.evaluate(() => { const els = [...document.querySelectorAll('h2')]; const t = els.find(e => e.textContent.includes('بلاغات')); if (t) t.scrollIntoView({ block: 'center' }); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/taqum-33-problems.png' });
  const txt = await page.evaluate(() => document.body.innerText);
  console.log('report visible to owner:', txt.includes('شاشة البصمة بتعلّق'));
  console.log('open counter:', (txt.match(/\d+ مفتوح/) || ['missing'])[0]);
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
