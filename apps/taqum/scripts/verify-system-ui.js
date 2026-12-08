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
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-owner');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate(() => { location.hash = '#/settings'; });
  await new Promise(r => setTimeout(r, 1500));
  // check one go-live item
  await page.evaluate(() => { const cb = document.querySelector('[data-golive="import_employees"]'); if (cb) cb.click(); });
  await new Promise(r => setTimeout(r, 1200));
  await page.evaluate(() => { const els = [...document.querySelectorAll('h2')]; const t = els.find(e => e.textContent.includes('التشغيل الحقيقي')); if (t) t.scrollIntoView({ block: 'start' }); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/taqum-31-golive-backup.png' });
  const txt = await page.evaluate(() => document.body.innerText);
  console.log('has go-live panel:', txt.includes('قائمة التشغيل الحقيقي'));
  console.log('has backup panel:', txt.includes('النسخ الاحتياطي والاستعادة'));
  console.log('counter:', (txt.match(/\d+\/9 تم/) || ['missing'])[0]);
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
