import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
await page.evaluate(x=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(x))?.click();},'مطبخ');await sleep(2400);
const r=await page.evaluate(()=>{
  const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').includes('اللي اتجهز'));
  if(!btn) return 'no-btn';
  btn.click(); return btn.textContent.trim();
});
console.log('clicked:',r);
await sleep(1500);
const n=await page.evaluate(()=>{
  const ts=[...document.querySelectorAll('table.data-table.cardify')];
  const t=ts[ts.length-1];
  if(t) window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-40,behavior:'instant'});
  return ts.length;
});
console.log('cardify tables:',n);
await sleep(800);
await page.screenshot({path:'/downloads/mobile-screens/05c-المطبخ-المكتملة.png'});console.log('05c');
await browser.close();console.log('done');
