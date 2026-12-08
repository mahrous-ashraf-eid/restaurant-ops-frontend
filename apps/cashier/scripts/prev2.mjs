import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.evaluateOnNewDocument(()=>{window.print=()=>{};});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');localStorage.removeItem('fh-kitchen-dismissed');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(1500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});
await sleep(2200);
// 1) kitchen ticket
await page.evaluate(()=>{const cards=[...document.querySelectorAll('.kitchen-card')].filter(c=>!(c.textContent||'').includes('اتلغى'));const c=cards.find(c=>c.querySelector('.k-seq')&&c.querySelector('.k-note'))||cards.find(c=>c.querySelector('.k-seq'))||cards[0];[...c.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='طباعة')?.click();});
await sleep(1500);
console.log('kitchen portal:',await page.evaluate(()=>!!document.querySelector('.print-portal-root')));
await page.screenshot({path:'/downloads/prev-kitchen-ticket.png'});
// 3) cancel ticket
await page.reload({waitUntil:'networkidle0'});await sleep(1500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('مطبخ'))?.click();});
await sleep(2200);
await page.evaluate(()=>{const c=[...document.querySelectorAll('.kitchen-card')].find(c=>(c.textContent||'').includes('اتلغى'));[...c.querySelectorAll('button')].find(b=>(b.textContent||'').includes('معاينة طباعة'))?.click();});
await sleep(1500);
console.log('cancel portal:',await page.evaluate(()=>!!document.querySelector('.print-portal-root')));
await page.screenshot({path:'/downloads/prev-cancel-ticket.png'});
// 2) receipt from Bills
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الفواتير'))?.click();});
await sleep(2200);
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='طباعة')?.click();});
await sleep(1800);
console.log('receipt portal:',await page.evaluate(()=>!!document.querySelector('.print-portal-root')));
await page.screenshot({path:'/downloads/prev-receipt.png'});
await browser.close();console.log('done');
