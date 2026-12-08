import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:860,height:1000});
page.setDefaultTimeout
page.on('pageerror',e=>console.log('PAGEERROR:',e.message));
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2600);
const clickFloor=async label=>{await page.evaluate(l=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes(l))?.click();},label);await sleep(1200);};
await clickFloor('الدور 2');
await page.screenshot({path:'/downloads/v0925-after-floor2.png'});
await clickFloor('الدور 3');
await page.screenshot({path:'/downloads/v0925-after-floor3.png'});
await clickFloor('الدور 1');
await page.screenshot({path:'/downloads/v0925-after-floor1.png'});
await browser.close();console.log('done');
