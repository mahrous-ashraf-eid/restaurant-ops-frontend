'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 850 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-emp-sara');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 2000));
  const swState = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'none';
    return reg.active ? 'active' : (reg.installing ? 'installing' : 'waiting');
  });
  console.log('service worker:', swState);
  // offline shell: cut network, reload, app shell should still render
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  const offlineOk = await page.evaluate(() => document.querySelector('#app') && document.querySelector('#app').innerHTML.length > 50);
  console.log('offline shell renders:', offlineOk);
  await page.screenshot({ path: '/downloads/taqum-27-pwa-offline.png' });
  await page.setOfflineMode(false);
  await page.reload({ waitUntil: 'networkidle0', timeout: 20000 });
  await new Promise(r => setTimeout(r, 800));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
