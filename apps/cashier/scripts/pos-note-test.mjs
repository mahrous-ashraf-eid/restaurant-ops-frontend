// POS per-item note: add item, open note row (no manager gate), type, verify.
import puppeteer from 'puppeteer-core';
const B='http://localhost:4601';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const login=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:1280,height:900});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{sessionStorage.setItem('fh-user',JSON.stringify(u));},login);
await page.reload({waitUntil:'networkidle0'});await sleep(1500);
// go to POS / cashier screen (default landing is POS for cashier)
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('كاشير'))?.click();});
await sleep(1500);
// add first product to cart
await page.evaluate(()=>{[...document.querySelectorAll('.product-tile')].find(e=>!(e.className||'').includes('sold-out'))?.click();});
await sleep(600);
const hasLine=await page.evaluate(()=>!!document.querySelector('.cart-line'));
// open the note row via the new button (must NOT trigger a manager PIN modal)
await page.evaluate(()=>{document.querySelector('.cl-notebtn')?.click();});
await sleep(400);
const mgrBlocked=await page.evaluate(()=>!document.querySelector('.cl-note-input'));
if(!mgrBlocked){await page.type('.cl-note-input','من غير بصل');await sleep(400);}
const noteShown=await page.evaluate(()=>(document.querySelector('.cl-note')?.textContent||'').includes('من غير بصل'));
console.log(JSON.stringify({hasLine,mgrBlocked,noteShown}));
await browser.close();
