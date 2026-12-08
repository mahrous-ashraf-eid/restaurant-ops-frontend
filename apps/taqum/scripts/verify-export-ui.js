const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto('http://localhost:4700', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-hr');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 500));
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await page.evaluate(() => { location.hash = '#/attendance?date=2026-11-25'; });
  await new Promise(r => setTimeout(r, 800));
  await page.evaluate(() => { const a = [...document.querySelectorAll('nav a, .sidebar a')].find(x => x.textContent.includes('الحضور')); if (a && !location.hash.includes('attendance')) a.click(); });
  await new Promise(r => setTimeout(r, 1600));
  console.log('hash:', await page.evaluate(() => location.hash));
  await page.screenshot({ path: '/downloads/taqum-32-attendance-export.png' });
  const has = await page.evaluate(() => [...document.querySelectorAll('a.btn')].map(a => a.textContent.trim()).filter(t => t.includes('CSV') || t.includes('الخام')));
  console.log('export buttons:', JSON.stringify(has));
  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
