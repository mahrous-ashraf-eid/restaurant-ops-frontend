const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0,200)); });
  await page.goto('http://localhost:4700/#/attendance?date=2026-11-25', { waitUntil: 'networkidle0', timeout: 20000 });
  await page.type('input[name=username]', 'demo-hr');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 2500));
  console.log('hash:', await page.evaluate(() => location.hash));
  console.log('h2s:', await page.evaluate(() => [...document.querySelectorAll('h2')].map(h => h.textContent.trim()).join(' | ')));
  console.log('a.btn texts:', await page.evaluate(() => [...document.querySelectorAll('a.btn')].map(a => a.textContent.trim()).join(' | ')));
  console.log('errors:', errors.slice(0,5));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
