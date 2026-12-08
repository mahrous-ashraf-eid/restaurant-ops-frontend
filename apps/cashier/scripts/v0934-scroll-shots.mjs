import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const targets=[
 ['مطبخ','05b-المطبخ-تكملة',900],
 ['أسعار اليوم','08b-أسعار-اليوم-تكملة',800],
 ['التقارير','10b-التقارير-تكملة',820],
 ['الورديات','11b-الورديات-تكملة',850],
 ['الدليل السريع','14b-الدليل-السريع-تكملة',820],
];
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:390,height:844});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
for(const [label,name,dy] of targets){
  await page.evaluate(l=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(l))?.click();},label);
  await sleep(2600);
  await page.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),dy);
  await sleep(900);
  await page.screenshot({path:`/downloads/mobile-screens/${name}.png`});
  console.log('shot',name);
}
await browser.close();console.log('done');
