import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox','--disable-dev-shm-usage','--lang=ar'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const u = await fetch('http://localhost:4600/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'manager', pin: '2222', branch: 'b1' }) }).then(r => r.json());
const screens = [['inventory','المخزون'], ['purchases','المشتريات'], ['reports','التقارير']];
async function tour(page, tag) {
  await page.goto('http://localhost:4600', { waitUntil: 'networkidle0' });
  await page.evaluate(u => { sessionStorage.setItem('fh-user', JSON.stringify(u)); localStorage.setItem('fh-theme', 'light'); }, u);
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(1300);
  for (const [name, label] of screens) {
    await page.evaluate(l => { [...document.querySelectorAll('button, a')].find(x => x.textContent.trim().startsWith(l))?.click(); }, label);
    await sleep(1200);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(150);
    await page.screenshot({ path: `shots/p11-${tag}-${name}.png` });
  }
}
let p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1.5 });
await tour(p, 'd');
await p.close();
p = await b.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await tour(p, 'm');
await p.close();
await b.close();
console.log('done');
