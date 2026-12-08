'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errors.push('console: ' + m.text()); });
  await page.goto('http://localhost:4700', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.setItem('taqum_punch_outbox', JSON.stringify([{ offline: true, captured_at: '2026-11-24 23:50', lat: 30.7866, lon: 31.0005, type: 'out' }])));
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0' });
  await page.type('input[name=username]', 'demo-emp-sara');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate(() => { location.hash = '#/my'; });
  await new Promise(r => setTimeout(r, 2200));
  await page.screenshot({ path: '/downloads/taqum-21-offline-outbox.png' });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
