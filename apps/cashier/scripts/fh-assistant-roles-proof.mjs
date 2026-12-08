import puppeteer from 'puppeteer-core';
const BASE = 'http://127.0.0.1:4600';
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage']});
const errors = [];
async function shot(userId, pin, file, askQ) {
  const page = await browser.newPage();
  await page.setViewport({width:1920, height:1080, deviceScaleFactor:1});
  page.on('pageerror', e => errors.push('pageerror: '+e.message));
  page.on('console', m => { if (m.type()==='error') errors.push('console: '+m.text()); });
  await page.goto(BASE, {waitUntil:'networkidle0'});
  await page.evaluate(async (u, p) => {
    const res = await fetch('/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({user_id:u, pin:p, branch:'b1'})});
    sessionStorage.setItem('fh-user', JSON.stringify(await res.json()));
  }, userId, pin);
  await page.reload({waitUntil:'networkidle0'});
  await page.waitForSelector('.asst-fab', {timeout:15000});
  await new Promise(r=>setTimeout(r,600));
  await page.click('.asst-fab');
  await page.waitForSelector('.asst-input', {timeout:8000});
  await new Promise(r=>setTimeout(r,1200));
  await page.type('.asst-input', askQ, {delay: 10});
  await page.click('.asst-send');
  await new Promise(r=>setTimeout(r,1800));
  await page.screenshot({path:file});
  await page.close();
}
await shot(3, '2222', '/downloads/fh-assistant-mgr.png', 'تحصيلات النهارده؟');
await shot(2, '1111', '/downloads/fh-assistant-cashier.png', 'حضور النهارده؟');
console.log('errors:', errors.length ? errors.slice(0,5).join(' | ') : 'none');
await browser.close();
