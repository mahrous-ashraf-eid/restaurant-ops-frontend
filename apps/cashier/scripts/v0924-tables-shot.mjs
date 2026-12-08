import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:820,height:950});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2500);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2200);
await page.screenshot({path:'/downloads/v0924-tables-full.png'});
// tap the مطبوعة filter
await page.evaluate(()=>{[...document.querySelectorAll('.status-oval')].find(b=>(b.textContent||'').includes('مطبوعة'))?.click();});await sleep(900);
await page.screenshot({path:'/downloads/v0924-tables-filter.png'});
// logout confirm modal
await page.evaluate(()=>{[...document.querySelectorAll('.status-oval')].find(b=>(b.textContent||'').includes('مطبوعة'))?.click();});await sleep(500);
await page.evaluate(()=>{[...document.querySelectorAll('.icon-btn')].find(b=>b.title==='تسجيل الخروج'||b.title==='خروج'||b.title)?.click();});await sleep(900);
await page.screenshot({path:'/downloads/v0924-tables-logout.png'});
const errs=[];page.on('pageerror',e=>errs.push(String(e)));await sleep(300);
await browser.close();console.log('done, errors:',errs.length);
