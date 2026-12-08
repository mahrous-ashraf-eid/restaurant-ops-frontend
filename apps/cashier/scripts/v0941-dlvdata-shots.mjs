import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2800);
async function nav(l){await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},l);await sleep(2400);}
async function chip(txt){await page.evaluate(x=>{[...document.querySelectorAll('.cat-chip')].find(n=>(n.textContent||'').trim()===x)?.click();},txt);await sleep(1800);}
await nav('الدليفري');
await chip('تقرير الطيارين');
await page.screenshot({path:'/downloads/mobile-screens/06d-الدليفري-تقرير-اليوم.png'});console.log('day');
await chip('هذا الأسبوع');
await page.screenshot({path:'/downloads/mobile-screens/06e-الدليفري-تقرير-الأسبوع.png'});console.log('week');
await chip('تسوية الطيار');
await page.screenshot({path:'/downloads/mobile-screens/06f-الدليفري-تسوية.png'});console.log('settle');
// open settle modal for first rider with balance
await page.evaluate(()=>{[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='سوّي الآن'|| (b.textContent||'').includes('تسوية'))?.click();});
await sleep(1200);
await page.screenshot({path:'/downloads/mobile-screens/06g-الدليفري-تسوية-مودال.png'});console.log('modal');
await browser.close();console.log('done');
