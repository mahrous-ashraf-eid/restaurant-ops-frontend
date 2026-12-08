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
  const login = async (u, p) => {
    await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
    await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }).catch(() => {}));
    await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
    await page.type('input[name=username]', u);
    await page.type('input[name=password]', p);
    await page.click('button[type=submit]');
    await page.waitForSelector('nav', { timeout: 10000 });
    await new Promise(r => setTimeout(r, 500));
    const skip = await page.$('.tour-card [data-x=skip]');
    if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  };
  await login('demo-hr', 'demo-1234');
  await page.evaluate(() => { location.hash = '#/attendance'; });
  await new Promise(r => setTimeout(r, 1200));
  await page.evaluate(() => { const el = document.querySelector('#fxPanel'); if (el) el.scrollIntoView({ block: 'center' }); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/taqum-24-fixreq-manager.png' });
  await login('demo-emp-sara', 'demo-1234');
  await page.evaluate(() => { location.hash = '#/my'; });
  await new Promise(r => setTimeout(r, 1200));
  await page.evaluate(() => { const els = [...document.querySelectorAll('h2')]; const t = els.find(e => e.textContent.includes('تصحيح')); if (t) t.scrollIntoView({ block: 'center' }); });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: '/downloads/taqum-25-fixreq-my.png' });
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
