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
  await new Promise(r => setTimeout(r, 900));
  // exercise the save path: change radius for Branch 1 to 250
  await page.evaluate(() => { const i = document.querySelector('[data-rad="1"]'); i.value = '250'; });
  await page.click('[data-save-branch="1"]');
  await new Promise(r => setTimeout(r, 900));
  await page.evaluate(() => { const els=[...document.querySelectorAll('h2')]; const t=els.find(e=>e.textContent.includes('جيوفنس')); if(t) t.scrollIntoView({block:'center'}); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/taqum-19-geofence.png' });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
