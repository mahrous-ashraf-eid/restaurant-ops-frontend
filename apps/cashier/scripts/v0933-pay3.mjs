import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cashier=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'general-manager', pin:'1111',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:1500,height:1000});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},cashier);
await page.reload({waitUntil:'networkidle0'});await sleep(2400);
await page.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الكاشير'))?.click();});await sleep(2200);
await page.evaluate(()=>{[...document.querySelectorAll('.product-card, .prod-card, [class*=product]')].find(el=>el.tagName==='BUTTON'||el.onclick)?.click();});await sleep(1200);
const info=await page.evaluate(()=>{
  const btns=[...document.querySelectorAll('button.btn-primary')].map(b=>({t:(b.textContent||'').trim().slice(0,30),d:b.disabled}));
  const b=[...document.querySelectorAll('button.btn-primary')].find(b=>!b.disabled&&/·/.test(b.textContent||''));
  if(b){b.click();return{clicked:(b.textContent||'').trim().slice(0,30),btns};}
  return{clicked:null,btns};
});
console.log(JSON.stringify(info));await sleep(1800);
await page.screenshot({path:'/downloads/v0933-pay.png'});
await browser.close();console.log('done');
