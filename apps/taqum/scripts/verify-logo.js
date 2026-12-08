const puppeteer=require('puppeteer-core');
const BASE='http://127.0.0.1:4700';
(async()=>{
  let cookie='';
  const api=async(m,p,body)=>{const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined});const sc=r.headers.get('set-cookie');if(sc)cookie=sc.split(';')[0];return {s:r.status,j:await r.json().catch(()=>null)};};
  await api('POST','/api/auth/login',{username:'demo-owner',password:'demo-1234'});
  const run=(await api('POST','/api/payroll/run',{month:'2026-11'})).j;
  const detail=(await api('GET','/api/payroll/runs/'+run.run_id)).j;
  const itemId=(detail.items||detail.run.items)[0].id;
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(); await page.setViewport({width:1440,height:960});
  await page.goto(BASE,{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,700));
  await page.screenshot({path:'/downloads/taqum-49-reallogo-login.png'});
  await page.type('input[name=username]','demo-owner');
  await page.type('input[name=password]','demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav',{timeout:10000});
  await new Promise(r=>setTimeout(r,700));
  const skip=await page.$('.tour-card [data-x=skip]'); if(skip){await skip.click();await new Promise(r=>setTimeout(r,300));}
  await page.screenshot({path:'/downloads/taqum-50-reallogo-header.png',clip:{x:900,y:0,width:540,height:140}});
  // payslip print with logo (owner token)
  const page2=await browser.newPage(); await page2.setViewport({width:900,height:1100});
  await page2.setCookie({name:'taqum_session',value:cookie.split('=')[1],domain:'127.0.0.1'});
  await page2.goto(BASE+'/payslip/'+itemId+'/print',{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,500));
  await page2.screenshot({path:'/downloads/taqum-51-reallogo-payslip.png'});
  await browser.close();
  console.log('ok item',itemId);
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
