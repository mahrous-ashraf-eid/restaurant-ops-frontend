import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const screens=[
 ['الرئيسية','01-الرئيسية'],
 ['الكاشير','02-الكاشير'],
 ['الفواتير','03-الفواتير'],
 ['الطاولات','04-الطاولات'],
 ['مطبخ','05-المطبخ'],
 ['الدليفري','06-الدليفري'],
 ['التحصيلات','07-التحصيلات-والمدفوعات'],
 ['أسعار اليوم','08-أسعار-اليوم'],
 ['العملاء','09-العملاء'],
 ['التقارير','10-التقارير'],
 ['الورديات','11-الورديات'],
 ['مزامنة الأحداث','12-مزامنة-الأحداث'],
 ['سجل التدقيق','13-سجل-التدقيق'],
 ['الدليل السريع','14-الدليل-السريع'],
];
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:390,height:844});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
const labels=await page.evaluate(()=>[...document.querySelectorAll('.nav-btn')].map(n=>(n.textContent||'').trim().replace(/\s+/g,' ')));
console.log('nav:',labels.join(' | '));
for(const [label,name] of screens){
  const ok=await page.evaluate(l=>{const b=[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(l));if(b){b.click();return true;}return false;},label);
  if(!ok){console.log('MISS',label);continue;}
  await sleep(2600);
  await page.screenshot({path:`/downloads/mobile-screens/${name}.png`});
  console.log('shot',name);
}
await browser.close();console.log('done');
