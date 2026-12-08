const puppeteer=require('puppeteer-core');
const BASE=process.env.BASE||'http://127.0.0.1:4700';
(async()=>{
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(); await page.setViewport({width:1440,height:960});
  // 1) login screen with real logo
  await page.goto(BASE,{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,800));
  await page.screenshot({path:'/downloads/taqum-46-illu-login.png'});
  // login (fresh localStorage => tour shows)
  await page.type('input[name=username]','demo-owner');
  await page.type('input[name=password]','demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav',{timeout:10000});
  await new Promise(r=>setTimeout(r,900));
  // 2) tour step 1 (home illustration) light
  await page.screenshot({path:'/downloads/taqum-47-illu-tour-light.png'});
  // tour steps: click التالي twice for calendar, thrice for money
  const next=await page.$('.tour-card [data-x=next]');
  if(next){await next.click();await new Promise(r=>setTimeout(r,400));}
  const next2=await page.$('.tour-card [data-x=next]');
  if(next2){await next2.click();await new Promise(r=>setTimeout(r,400));}
  const next3=await page.$('.tour-card [data-x=next]');
  if(next3){await next3.click();await new Promise(r=>setTimeout(r,400));}
  await page.evaluate(()=>{document.documentElement.classList.add('dark');});
  await new Promise(r=>setTimeout(r,400));
  await page.screenshot({path:'/downloads/taqum-48-illu-tour-money-dark.png',captureBeyondViewport:false});
  await page.evaluate(()=>{document.documentElement.classList.remove('dark');});
  await browser.close();
  console.log('ok');
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
