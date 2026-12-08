import puppeteer from 'puppeteer-core';
const B = 'http://localhost:4601';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
// login screen
await page.goto(B, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/logo-1-login.png' });
// app header, light
const login = await (await fetch(B + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'general-manager', pin: '1111', branch: 'b1' }) })).json();
await page.evaluate(u => { localStorage.setItem('fh-theme', 'light'); sessionStorage.setItem('fh-user', JSON.stringify(u)); }, login);
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/logo-2-header-light.png', clip: { x: 900, y: 0, width: 386, height: 400 } });
// dark
await page.evaluate(() => localStorage.setItem('fh-theme', 'dark'));
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await page.screenshot({ path: '/downloads/logo-3-header-dark.png', clip: { x: 900, y: 0, width: 386, height: 400 } });
await browser.close();
console.log('done');
