import puppeteer from 'puppeteer-core';
const B='http://localhost:4600';const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const owner=await(await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username: 'manager', pin:'2222',branch:'b1'})})).json();
const screens=[
 ['الرئيسية','01-الرئيسية'],['الكاشير','02-الكاشير'],['الفواتير','03-الفواتير'],['الطاولات','04-الطاولات'],
 ['مطبخ','05-المطبخ'],['الدليفري','06-الدليفري'],['التحصيلات','07-التحصيلات-والمدفوعات'],['أسعار اليوم','08-أسعار-اليوم'],
 ['العملاء','09-العملاء'],['التقارير','10-التقارير'],['الورديات','11-الورديات'],['مزامنة الأحداث','12-مزامنة-الأحداث'],
 ['سجل التدقيق','13-سجل-التدقيق'],['الدليل السريع','14-الدليل-السريع'],
];
const scrolls=[
 ['مطبخ','05b-المطبخ-تكملة',1000],['أسعار اليوم','08b-أسعار-اليوم-تكملة',900],
 ['التقارير','10b-التقارير-تكملة',950],['الورديات','11b-الورديات-تكملة',1000],['الدليل السريع','14b-الدليل-السريع-تكملة',950],
];
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const page=await browser.newPage();await page.setViewport({width:440,height:956,deviceScaleFactor:3});
await page.goto(B,{waitUntil:'networkidle0'});
await page.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await page.reload({waitUntil:'networkidle0'});await sleep(2600);
for(const [label,name] of screens){
  await page.evaluate(l=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(l))?.click();},label);
  await sleep(2400);
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.screenshot({path:`/downloads/mobile-screens/${name}.png`});
  console.log('shot',name);
}
for(const [label,name,dy] of scrolls){
  await page.evaluate(l=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes(l))?.click();},label);
  await sleep(2400);
  await page.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),dy);
  await sleep(900);
  await page.screenshot({path:`/downloads/mobile-screens/${name}.png`});
  console.log('shot',name);
}
// tablet POS
const tp=await browser.newPage();await tp.setViewport({width:1024,height:1366,deviceScaleFactor:2});
await tp.goto(B,{waitUntil:'networkidle0'});
await tp.evaluate(u=>{localStorage.setItem('fh-theme','light');sessionStorage.setItem('fh-user',JSON.stringify(u));},owner);
await tp.reload({waitUntil:'networkidle0'});await sleep(2600);
await tp.evaluate(()=>{[...document.querySelectorAll('.nav-btn')].find(n=>(n.textContent||'').includes('الكاشير'))?.click();});await sleep(2600);
await tp.screenshot({path:'/downloads/mobile-screens/02t-الكاشير-تابلت.png'});
console.log('shot tablet pos');
await browser.close();console.log('done');
