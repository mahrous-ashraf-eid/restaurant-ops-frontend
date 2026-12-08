'use strict';
// Visual verification: login, screenshot each main screen, check for console errors.
const puppeteer = require('puppeteer-core');

const BASE = 'http://localhost:4700';
const OUT = process.env.OUT || '/downloads';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-prefers-reduced-motion', '--font-render-hinting=none'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  const shot = (name) => page.screenshot({ path: `${OUT}/taqum-${name}.png` });

  await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 20000 });
  await shot('01-login');

  await page.type('input[name=username]', 'demo-owner');
  await page.type('input[name=password]', 'demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('.cards', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 600));
  // dismiss tour if shown
  const skip = await page.$('.tour-card [data-x=skip]');
  if (skip) { await skip.click(); await new Promise(r => setTimeout(r, 300)); }
  await shot('02-dashboard');

  const nav = async (id, name, wait = 500) => {
    await page.evaluate((id) => { location.hash = '#/' + id; }, id);
    await new Promise(r => setTimeout(r, wait));
    await shot(name);
  };
  await nav('employees', '03-employees', 800);
  // open first employee profile
  await page.evaluate(() => document.querySelector('#empBody tr')?.click());
  await new Promise(r => setTimeout(r, 800));
  await shot('04-employee-profile');
  await nav('kiosk', '05-kiosk', 600);
  await nav('shifts', '06-shifts', 800);
  await nav('attendance', '07-attendance', 1000);
  await nav('payroll', '08-payroll', 700);
  await nav('devices', '09-devices', 700);
  await nav('roles', '10-roles', 700);
  await nav('integrations', '11-integrations', 700);

  // mobile viewport spot-check
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => { location.hash = '#/dashboard'; });
  await new Promise(r => setTimeout(r, 900));
  await shot('12-mobile-dashboard');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  await browser.close();
  console.log(JSON.stringify({ errors, horizontalOverflowPx: overflow }, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
