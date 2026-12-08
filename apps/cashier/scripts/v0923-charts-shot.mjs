import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:820,height:1200});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('التقارير')||(n.textContent||'').includes('تحليل'))?.click();});await sleep(2500);
// pick last 30 days for richer charts
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('30'))?.click();});await sleep(2500);
await page.screenshot({path:'/downloads/v0923-reports-top.png'});
await page.evaluate(()=>{window.scrollBy(0,1100);});await sleep(500);
await page.screenshot({path:'/downloads/v0923-reports-mid.png'});
await page.evaluate(()=>{window.scrollBy(0,1400);});await sleep(500);
await page.screenshot({path:'/downloads/v0923-reports-bottom.png'});
const errs=[];page.on('pageerror',e=>errs.push(String(e)));
await browser.close();console.log('done, pageerrors:',errs.length);
