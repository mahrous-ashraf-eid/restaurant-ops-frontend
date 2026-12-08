import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const mgr=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const errs=[];
const open=async(theme,w,h)=>{const page=await browser.newPage();await page.setViewport({width:w,height:h});
  page.on('pageerror',e=>errs.push(e.message));
  await page.goto(B,{waitUntil:'networkidle0'});
  await page.evaluate((u,th)=>{localStorage.setItem('fh-theme',th);sessionStorage.setItem('fh-user',JSON.stringify(u));},mgr,theme);
  await page.reload({waitUntil:'networkidle0'});await sleep(2500);
  await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الطاولات'))?.click();});await sleep(2600);return page;};
// wide light: all floors view is per-floor; use الدور 2 (mix of states) at 1500px -> 5 across
let p=await open('light',1500,950);
await p.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('الدور 2'))?.click();});await sleep(1500);
await p.screenshot({path:'/downloads/v0928-wide5.png'});
await p.close();
// dark check
p=await open('dark',1500,950);
await p.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('الدور 2'))?.click();});await sleep(1500);
await p.screenshot({path:'/downloads/v0928-dark.png'});
await p.close();
await browser.close();console.log('done; js errors:',errs.length);
