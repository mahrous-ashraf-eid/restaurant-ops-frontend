import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const shots=[
 ['مطبخ','05-المطبخ',0],['الدليفري','06-الدليفري',0],['العملاء','09-العملاء',0],
 ['التقارير','10-التقارير',0],['التقارير','10b-التقارير-تكملة',950],
 ['الورديات','11b-الورديات-تكملة',1000],['مزامنة الأحداث','12-مزامنة-الأحداث',0],
 ['سجل التدقيق','13-سجل-التدقيق',0],['الدليل السريع','14-الدليل-السريع',0],['الإعدادات','15-الإعدادات-والفروع',0],
];
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
for(const [label,name,dy] of shots){
  await page.evaluate(l=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(l))?.click();},label);
  await sleep(2400);
  await page.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),dy);
  await sleep(900);
  await page.screenshot({path:`/downloads/mobile-screens/${name}.png`});
  console.log('shot',name);
}
await browser.close();console.log('done');
