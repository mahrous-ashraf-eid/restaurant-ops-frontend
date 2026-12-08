import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
// MOBILE light
let page=await browser.newPage();await page.setViewport({width:390,height:844});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('التقارير'))?.click();});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('مبيعات آخر'))?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0923-mobile-trend.png'});
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('حسب الفئة'))?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0923-mobile-donut.png'});
await page.close();
// DESKTOP dark
page=await browser.newPage();await page.setViewport({width:820,height:1200});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','dark');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('التقارير'))?.click();});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('مبيعات آخر'))?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0923-dark-trend.png'});
await page.evaluate(()=>{[...document.querySelectorAll('h3')].find(h=>(h.textContent||'').includes('حسب الفئة'))?.scrollIntoView({block:'start'});});await sleep(600);
await page.screenshot({path:'/downloads/v0923-dark-donut.png'});
await browser.close();console.log('done');
