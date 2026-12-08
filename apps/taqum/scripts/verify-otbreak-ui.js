'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-hr');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate((id) => { location.hash = '#/payroll/' + id; }, process.env.RUN_ID);
  await new Promise(r => setTimeout(r, 1000));
  await page.evaluate(() => { const t=[...document.querySelectorAll('code')].find(e=>e.textContent.trim()==='DEM-0003'); if(t) t.scrollIntoView({block:'center'}); }); await new Promise(r=>setTimeout(r,400)); await page.screenshot({ path: '/downloads/taqum-20-ot-breakdown.png' });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
