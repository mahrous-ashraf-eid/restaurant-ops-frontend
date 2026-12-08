const puppeteer = require('puppeteer-core');
const BASE='http://127.0.0.1:4700';
(async()=>{
  let cookie='';
  const api = async (m,p,body)=>{ const r=await fetch(BASE+p,{method:m,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined}); const sc=r.headers.get('set-cookie'); if(sc) cookie=sc.split(';')[0]; return {s:r.status,j:await r.json().catch(()=>null)}; };
  await api('POST','/api/auth/login',{username:'demo-owner',password:'demo-1234'});
  if(!cookie) throw new Error('login failed');
  const emps=(await api('GET','/api/employees')).j.employees;
  const e2=emps.find(e=>e.code==='DEM-0002');
  const del=await api('DELETE','/api/employees/'+e2.id);
  console.log('deactivate DEM-0002:',del.s);
  const ov=(await api('GET','/api/analytics/overview?days=30')).j;
  console.log('turnover terms:',ov.turnover.termsInPeriod,'estimated:',ov.turnover.estimated);
  console.log('explain:',ov.turnover.explain);
  if(ov.turnover.estimated!==false) throw new Error('expected real-dates basis');
  const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage(); await page.setViewport({width:1440,height:1200});
  await page.goto(BASE,{waitUntil:'networkidle0',timeout:20000});
  await page.type('input[name=username]','demo-owner');
  await page.type('input[name=password]','demo-1234');
  await page.click('button[type=submit]');
  await page.waitForSelector('nav',{timeout:10000});
  await new Promise(r=>setTimeout(r,500));
  const skip=await page.$('.tour-card [data-x=skip]'); if(skip){await skip.click();await new Promise(r=>setTimeout(r,300));}
  await page.evaluate(()=>{location.hash='#/analytics';});
  await new Promise(r=>setTimeout(r,1800));
  const sum=await page.$('details summary'); if(sum){await sum.click(); await new Promise(r=>setTimeout(r,400));}
  await page.screenshot({path:'/downloads/taqum-37-turnover-real-dates.png'});
  await browser.close();
  console.log('ok screenshot');
})().catch(e=>{console.error('FAIL:',e.message);process.exit(1)});
