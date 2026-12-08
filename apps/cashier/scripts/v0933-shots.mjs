import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=async(u,p)=>await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:u,pin:p,branch:'b1'})})).json();
const mgr=await login(1,'2222'),cashier=await login(2,'1111');
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const errs=[];const page=await browser.newPage();await page.setViewport({width:1500,height:1000});
page.on('pageerror',e=>errs.push(e.message));
// 1) tables screen (cards must be unchanged)
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},mgr);
await page.reload({waitUntil:'networkidle0'});await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2200);
await page.screenshot({path:'/downloads/v0933-tables.png'});
// 2) cashier opens an occupied table -> POS -> pay modal
await page.evaluate(u=>{sessionStorage.setItem('fh-user',JSON.stringify(u));},cashier);
await page.reload({waitUntil:'networkidle0'});await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2200);
await page.evaluate(()=>{[...document.querySelectorAll('.table-card.occupied')][0]?.click();});await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>b.classList.contains('btn-primary')&&!b.disabled&&(b.textContent||'').trim().length>3)?.click();});await sleep(2000);
await page.screenshot({path:'/downloads/v0933-pay.png'});
// 3) kitchen screen (btn-sm rows)
await page.evaluate(u=>{sessionStorage.setItem('fh-user',JSON.stringify(u));},mgr);
await page.reload({waitUntil:'networkidle0'});await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});await sleep(2200);
await page.screenshot({path:'/downloads/v0933-kitchen.png'});
await browser.close();console.log('done; js errors:',errs.length,errs.slice(0,2));
