import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';
const browser = await puppeteer.launch({ executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width:390, height:844, deviceScaleFactor:2 });
const login = await (await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
await page.goto(B, { waitUntil:'networkidle0' });
await page.evaluate(u => sessionStorage.setItem('fh-user', JSON.stringify(u)), login);
await page.reload({ waitUntil:'networkidle0' });
await page.evaluate(() => localStorage.setItem('fh-theme','light'));
await page.reload({ waitUntil:'networkidle0' });
const btns = await page.$$('button');
for (const b of btns) { const t = await b.evaluate(el=>el.textContent||''); if (t.trim().startsWith('التقارير')) { await b.click(); break; } }
await new Promise(r=>setTimeout(r,1500));
await page.evaluate(() => { const els=[...document.querySelectorAll('.eta-note')]; const el=els[els.length-1]; if (el) el.scrollIntoView({block:'center'}); });
await new Promise(r=>setTimeout(r,400));
await page.screenshot({ path:'shots/p12-m-reports-nocost.png' });
await browser.close();
console.log('done');
