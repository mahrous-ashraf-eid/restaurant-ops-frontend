import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:760,height:1150});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(2000);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الكاشير'))?.click();});await sleep(2000);
await page.evaluate(()=>{[...document.querySelectorAll('.cat-chip')].filter(c=>/أسماك/.test(c.textContent||''))[0]?.click();});
await sleep(1500);
await page.evaluate(()=>{document.querySelector('.product-tile')?.click();});
await sleep(1200);
const ins=await page.$$('.modal input');
if(ins.length>=2){await ins[0].click({clickCount:3});await ins[0].type('360');await ins[1].click();await ins[1].type('0.94');await ins[1].press('Enter');await sleep(1200);}
const open=await page.evaluate(()=>document.querySelector('.modal')?.textContent?.includes('التسوية'));
console.log('method modal:',open);
console.log('note always visible:',await page.evaluate(()=>!!document.querySelector('.modal .field input')));
console.log('save disabled before pick:',await page.evaluate(()=>document.querySelector('.modal .btn-primary')?.disabled));
await page.screenshot({path:'/downloads/v0920-modal-open.png'});
// pick مقلي and type a note
await page.evaluate(()=>{[...document.querySelectorAll('.modal .cat-chip')].find(c=>(c.textContent||'').includes('مقلي'))?.click();});
await sleep(400);
const noteInput=await page.$('.modal .field input');
await noteInput.click();await noteInput.type('مقرمش اوي');
await sleep(300);
console.log('save enabled after fry pick:',await page.evaluate(()=>!document.querySelector('.modal .btn-primary')?.disabled));
await page.screenshot({path:'/downloads/v0920-modal-fry-note.png'});
// save -> cart line should carry note
await page.evaluate(()=>{document.querySelector('.modal .btn-primary')?.click();});
await sleep(900);
console.log('cart has note:',await page.evaluate(()=>document.body.textContent.includes('مقرمش اوي')));
// special empty -> save blocked
await page.evaluate(()=>{document.querySelector('.product-tile')?.click();});
await sleep(1200);
const ins2=await page.$$('.modal input');
if(ins2.length>=2){await ins2[0].click({clickCount:3});await ins2[0].type('360');await ins2[1].click();await ins2[1].type('0.5');await ins2[1].press('Enter');await sleep(1200);}
await page.evaluate(()=>{[...document.querySelectorAll('.modal .cat-chip')].find(c=>(c.textContent||'').includes('تسوية خاصة'))?.click();});
await sleep(400);
console.log('special empty save disabled:',await page.evaluate(()=>document.querySelector('.modal .btn-primary')?.disabled));
await page.screenshot({path:'/downloads/v0920-modal-special-empty.png'});
await browser.close();console.log('done');
