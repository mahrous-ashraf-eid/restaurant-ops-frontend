import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2800);
async function nav(l){await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},l);await sleep(2400);}
async function chip(txt){const ok=await page.evaluate(x=>{const b=[...document.querySelectorAll('.cat-chip')].find(n=>(n.textContent||'').trim()===x);if(b){b.click();return true}return false;},txt);await sleep(1800);return ok;}
await nav('الدليفري');
await chip('تقرير الطيارين');
await page.screenshot({path:'/downloads/mobile-screens/06d-الدليفري-تقرير-اليوم.png'});console.log('day');
console.log('week chip:',await chip('الأسبوع'));
await page.screenshot({path:'/downloads/mobile-screens/06e-الدليفري-تقرير-الأسبوع.png'});console.log('week');
console.log('settle chip:',await chip('تسوية الطيار'));
await page.screenshot({path:'/downloads/mobile-screens/06f-الدليفري-تسوية.png'});console.log('settle');
const clicked=await page.evaluate(()=>{const b=[...document.querySelectorAll('td.cell-actions button')].find(b=>!b.disabled);if(b){b.click();return true}return false;});
console.log('modal open:',clicked);await sleep(1300);
await page.screenshot({path:'/downloads/mobile-screens/06g-الدليفري-تسوية-مودال.png'});console.log('modal');
await browser.close();console.log('done');
