// فحص مكان المساعد الجديد (مدخل في الشريط الجانبي + قائمة المزيد على الموبايل) ولقطات الإثبات
const { spawn } = require('child_process');
const fs = require('fs');
const { launch, sleep } = require('/tmp/ct-hr/tests/ui-qa/lib.js');
const PORT = 8097, base = 'http://127.0.0.1:' + PORT;
const DB = '/tmp/qa/owner-nav.db';
for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(DB + ext); } catch (e) {} }
try { fs.rmSync('/tmp/qa/backups', { recursive: true, force: true }); } catch (e) {}
const env = { ...process.env, OWNER_DB: DB, PORT: String(PORT), OWNER_PASSWORD: 'owner123', OWNER_PIN: '1234' };
const log = fs.openSync('/tmp/qa/nav-server.log', 'w');
(async () => {
  const srv = spawn('node', ['--no-warnings', 'server.js'], { env, stdio: ['ignore', log, log] });
  let up = false;
  for (let i = 0; i < 40; i++) { await sleep(2000); try { const r = await fetch(base + '/login.html'); if (r.ok) { up = true; break; } } catch {} }
  if (!up) { console.log('SERVER DID NOT START'); console.log(fs.readFileSync('/tmp/qa/nav-server.log', 'utf8').slice(-1500)); srv.kill(); process.exit(1); }
  const b = await launch(9871);
  await b.view(1440, 1000, false);
  await b.go(base + '/');
  await b.ev(`(()=>{document.getElementById('classic').click(); return 1})()`); await sleep(400);
  await b.ev(`(()=>{document.getElementById('un').value='owner';document.getElementById('pw').value='owner123';document.getElementById('f').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 1})()`);
  await sleep(6000);
  await b.ev(`(()=>{document.querySelectorAll('button').forEach(x=>{if(/تخطي|skip/i.test(x.textContent)) x.click()}); return 1})()`); await sleep(1000);

  // 1) سطح المكتب: المدخل موجود في الشريط، مفيش زرار عايم، والمحتوى مش مغطى
  const desk = await b.ev(`(()=>{
    const ai=document.getElementById('ai-nav-btn');
    const fab=document.getElementById('asst-fab');
    const sb=document.getElementById('sidebar').getBoundingClientRect();
    const r=ai?ai.getBoundingClientRect():null;
    const navBtns=[...document.querySelectorAll('.nav-btn[data-tab]')].map(x=>x.getBoundingClientRect());
    const inside = r ? (r.left>=sb.left-1 && r.right<=sb.right+1 && r.top>=sb.top-1 && r.bottom<=sb.bottom+1) : false;
    const overlaps = r ? navBtns.some(o=>!(r.right<=o.left||r.left>=o.right||r.bottom<=o.top||r.top>=o.bottom)) : true;
    const fixedOver=[...document.querySelectorAll('body *')].filter(el=>{const s=getComputedStyle(el); if(s.position!=='fixed'||s.display==='none'||s.visibility==='hidden'||el.hidden) return false; if(el.closest('#bb-sheet,#asst-sheet,#bottombar,#toast')) return false; const q=el.getBoundingClientRect(); return q.width>24&&q.height>24&&q.bottom>0&&q.top<innerHeight;}).map(el=>el.id||el.className);
    return { aiVisible: !!ai && !ai.hidden && r.height>0, aiText: ai?ai.textContent.trim():'', fabPresent: !!fab, insideSidebar: inside, overlapsNav: overlaps, fixedOver, overflow: document.documentElement.scrollWidth>document.documentElement.clientWidth+2 };
  })()`);
  console.log('DESKTOP', JSON.stringify(desk));
  await b.shot('/tmp/qa/nav-desktop.png');
  console.log('desk-issues', JSON.stringify(b.take().filter(x=>!/401|502/.test(x))));

  // 2) فتح المساعد من المدخل + سؤال فعلي + إغلاق
  await b.ev(`document.getElementById('ai-nav-btn').click(); 1`); await sleep(700);
  const opened = await b.ev(`(()=>{const s=document.getElementById('asst-sheet'); return {open: !s.hidden, head: s.querySelector('.asst-head b').textContent, chips: s.querySelectorAll('.asst-chips button').length};})()`);
  console.log('OPEN', JSON.stringify(opened));
  await b.shot('/tmp/qa/nav-open.png');
  await b.ev(`(()=>{const c=document.querySelector('#asst-sheet .asst-chips button'); if(c) c.click(); return 1})()`); await sleep(2500);
  const answer = await b.ev(`(()=>{const m=[...document.querySelectorAll('#asst-log .asst-msg.a')]; return m.length?m[m.length-1].textContent.slice(0,120):''})()`);
  console.log('ANSWER', JSON.stringify(answer));
  await b.shot('/tmp/qa/nav-answer.png');
  await b.ev(`document.getElementById('asst-close').click(); 1`); await sleep(400);
  const closed = await b.ev(`document.getElementById('asst-sheet').hidden`);
  console.log('CLOSED', closed);
  console.log('open-issues', JSON.stringify(b.take().filter(x=>!/401|502/.test(x))));

  // 3) موبايل: قائمة المزيد فيها المساعد، وفتحه شغال
  await b.view(390, 844, true);
  await b.go(base + '/'); await sleep(4000);
  const mobBefore = await b.ev(`(()=>({fab: !!document.getElementById('asst-fab'), sidebar: getComputedStyle(document.getElementById('sidebar')).display, overflow: document.documentElement.scrollWidth>document.documentElement.clientWidth+2}))()`);
  console.log('MOBILE', JSON.stringify(mobBefore));
  await b.ev(`document.getElementById('bb-more').click(); 1`); await sleep(700);
  const sheetList = await b.ev(`(()=>{const l=document.getElementById('bb-sheet-list'); return [...l.children].map(c=>c.textContent.trim()).slice(0,4);})()`);
  console.log('MORE-LIST', JSON.stringify(sheetList));
  await b.shot('/tmp/qa/nav-mobile-more.png');
  await b.ev(`(()=>{const l=document.getElementById('bb-sheet-list'); const ai=[...l.children].find(c=>/المساعد/.test(c.textContent)); if(ai) ai.click(); return 1})()`); await sleep(900);
  const mobOpen = await b.ev(`(()=>{const s=document.getElementById('asst-sheet'); const r=s.getBoundingClientRect(); return {open: !s.hidden, w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(innerHeight-r.bottom), fits: r.top>=0&&r.bottom<=innerHeight+1};})()`);
  console.log('MOBILE-OPEN', JSON.stringify(mobOpen));
  await b.shot('/tmp/qa/nav-mobile-open.png');
  console.log('mobile-issues', JSON.stringify(b.take().filter(x=>!/401|502/.test(x))));
  b.close(); srv.kill();
  console.log('SERVER-LOG', fs.readFileSync('/tmp/qa/nav-server.log', 'utf8').split('\n').filter(l=>/seeding|backup|first run|جاهزة/.test(l)).join(' | '));
  process.exit(0);
})();
