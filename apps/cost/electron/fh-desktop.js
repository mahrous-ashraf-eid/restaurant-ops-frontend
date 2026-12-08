'use strict';
/* Nour El Bahr desktop shell, shared by cashier, warehouse, accounting and cost.
   One server runs inside the app; data stays on this PC. What this file adds:
   - one window only (second launch just focuses the first)
   - data folder in the user profile (not inside the program folder, so updates never touch it)
   - automatic database backup before the first run of every new version, plus one per day (last 7 kept)
   - start check: if a new version cannot start twice in a row, the backup made before it is put back
   - update check (electron-updater) from a web folder set in update-config.json; empty means off
   - a small status pill: no internet, update downloading, update ready (installs only when the app is closed)
   Nothing here talks to the internet except the update check. */
const { app, BrowserWindow, shell, Menu, dialog } = require('electron');
const ICONP = (() => { try { const p = require('path').join(__dirname, 'icon.png'); return require('fs').existsSync(p) ? p : undefined; } catch (e) { return undefined; } })(); // window and taskbar icon
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const net = require('net');

function readJson(p, fb) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return fb; } }
function writeJson(p, v) { try { fs.writeFileSync(p, JSON.stringify(v, null, 2)); } catch (e) { /* best effort */ } }

function waitForPort(port, tries = 120) {
  return new Promise((resolve, reject) => {
    const attempt = (left) => {
      const s = net.connect(port, '127.0.0.1');
      s.once('connect', () => { s.end(); resolve(); });
      s.once('error', () => { if (left <= 0) return reject(new Error('server did not start')); setTimeout(() => attempt(left - 1), 500); });
    };
    attempt(tries);
  });
}

// copy the database (and its -wal/-shm companions) into backups/<label>/; keep the newest `keep` folders
function backupDb(dbFile, backupsDir, label, keep = 7) {
  if (!fs.existsSync(dbFile)) return null;
  const dest = path.join(backupsDir, label);
  fs.mkdirSync(dest, { recursive: true });
  for (const ext of ['', '-wal', '-shm']) { const f = dbFile + ext; if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dest, path.basename(f))); }
  const dirs = fs.readdirSync(backupsDir).filter((d) => fs.statSync(path.join(backupsDir, d)).isDirectory()).sort();
  while (dirs.length > keep) fs.rmSync(path.join(backupsDir, dirs.shift()), { recursive: true, force: true });
  return dest;
}
function restoreDb(dbFile, fromDir) {
  for (const ext of ['', '-wal', '-shm']) { try { fs.rmSync(dbFile + ext, { force: true }); } catch (e) { /* */ } }
  for (const f of fs.readdirSync(fromDir)) fs.copyFileSync(path.join(fromDir, f), path.join(path.dirname(dbFile), f));
}

function run(cfg) {
  // cfg: { appName, title, port, serverEntry, bootstrap?, dbEnv, dbName, extraEnv?, bg?, width?, height?, extraDbEnv? }
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  let win = null, server = null, quitting = false;
  let role = { mode: 'server' };
  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const backupsDir = path.join(userData, 'backups');
  const logsDir = path.join(userData, 'logs');
  const statePath = path.join(userData, 'desktop-state.json');
  const dbFile = path.join(dataDir, cfg.dbName);
  const version = app.getVersion();
  for (const d of [dataDir, backupsDir, logsDir]) fs.mkdirSync(d, { recursive: true });
  const log = (m) => { try { fs.appendFileSync(path.join(logsDir, 'desktop.log'), new Date().toISOString() + ' ' + m + '\n'); } catch (e) { /* */ } };


  // Branch role (cashier only): this PC is the branch server (own database, listens on the branch network)
  // or a cashier PC that just opens the branch server (no local server, no local database).
  const rolePath = path.join(userData, 'branch-role.json');
  function askRole() {
    return new Promise((resolve) => {
      const html = '<meta charset="utf-8"><body dir="rtl" style="font-family:system-ui,sans-serif;background:#F3EEE2;padding:26px;color:#14261C"><h2>الجهاز ده إيه في الفرع؟</h2>'
        + '<p><button onclick="location=\'fh-role://server\'" style="padding:14px 18px;font-size:16px;border-radius:10px;border:0;background:#14261C;color:#fff;width:100%">سيرفر الفرع (الجهاز الأساسي اللي فيه البيانات والطابعات)</button></p>'
        + '<p style="margin-top:22px">أو جهاز كاشير عادي بيفتح على سيرفر الفرع، اكتب عنوانه:</p>'
        + '<form onsubmit="location=\'fh-role://client?u=\'+encodeURIComponent(document.getElementById(\'u\').value);return false"><input id="u" dir="ltr" placeholder="http://192.168.1.10:4610" style="width:100%;padding:12px;font-size:16px;border-radius:10px;border:1px solid #bbb"><p><button style="padding:12px 18px;font-size:16px;border-radius:10px;border:0;background:#8A5A00;color:#fff;width:100%">جهاز كاشير (يتصل بالسيرفر)</button></p></form></body>';
      const w = new BrowserWindow({ ...(ICONP ? { icon: ICONP } : {}), width: 620, height: 520, title: cfg.title, autoHideMenuBar: true, backgroundColor: '#F3EEE2', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      let done = false;
      const finish = (r) => { if (done) return; done = true; try { w.destroy(); } catch (e) { /* */ } resolve(r); };
      w.webContents.on('will-navigate', (ev, url) => {
        if (!url.startsWith('fh-role://')) return;
        ev.preventDefault();
        if (url.startsWith('fh-role://server')) return finish({ mode: 'server' });
        const u = decodeURIComponent((url.split('?u=')[1] || '')).trim();
        if (!/^https?:\/\/[A-Za-z0-9._-]+(:\d{1,5})?\/?$/.test(u)) { w.webContents.executeJavaScript("alert('العنوان غلط. مثال: http://192.168.1.10:4610')"); return; }
        finish({ mode: 'client', serverUrl: u.replace(/\/$/, '') });
      });
      w.on('closed', () => finish(null));
      w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    });
  }

  function prepareData() {
    const st = readJson(statePath, { lastGood: null, lastBackup: null, failedStarts: 0, lastDay: null });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); // v0.1.24: يوم النسخة الاحتياطية بتوقيت القاهرة مش UTC
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    // two failed starts in a row on a new version: put the pre-update backup back
    if (st.failedStarts >= 2 && st.lastBackup && fs.existsSync(st.lastBackup)) {
      log('restoring backup ' + st.lastBackup + ' after failed starts');
      restoreDb(dbFile, st.lastBackup);
      st.failedStarts = 0;
      st.restored = { at: stamp, from: st.lastBackup, version };
    }
    if (st.lastGood !== version) { const b = backupDb(dbFile, backupsDir, stamp + '_before-' + version); if (b) st.lastBackup = b; }
    else if (st.lastDay !== day) { backupDb(dbFile, backupsDir, stamp + '_daily'); }
    st.lastDay = day;
    st.failedStarts = (st.failedStarts || 0) + 1; // cleared once the server answers
    writeJson(statePath, st);
    return st;
  }
  function markGood() { const st = readJson(statePath, {}); st.lastGood = version; st.failedStarts = 0; writeJson(statePath, st); }

  function startServer() {
    const env = { ...process.env, PORT: String(cfg.port), HOST: (cfg.roleChoice && role.mode === 'server') ? '0.0.0.0' : '127.0.0.1', [cfg.dbEnv]: dbFile, ELECTRON_RUN_AS_NODE: '1', ...(cfg.extraEnv ? cfg.extraEnv(dataDir) : {}) };
    const args = cfg.bootstrap ? ['-e', cfg.bootstrap, cfg.serverEntry] : [cfg.serverEntry];
    server = spawn(process.execPath, args, { env, cwd: dataDir, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = fs.createWriteStream(path.join(logsDir, 'server.log'), { flags: 'a' });
    server.stdout.pipe(out); server.stderr.pipe(out);
    server.on('exit', (c) => { log('server exited ' + c); if (!quitting) { quitting = true; app.quit(); } });
  }

  const PILL_CSS = '#fh-pill{position:fixed;inset-block-end:12px;inset-inline-start:12px;z-index:2147483647;background:#14261C;color:#fff;font:600 13px system-ui,sans-serif;padding:8px 14px;border-radius:99px;box-shadow:0 2px 10px #0006;display:none;max-width:70vw}#fh-pill.on{display:block}#fh-pill.warn{background:#7a4b00}';
  const PILL_JS = `(()=>{if(window.__fhPill)return;let p=document.createElement('div');p.id='fh-pill';p.setAttribute('role','status');document.body.appendChild(p);
    const st={off:!navigator.onLine,upd:''};const draw=()=>{const m=st.off?'مفيش إنترنت · الشغل شغال ومحفوظ عندك وهيتبعت لما النت يرجع':st.upd;p.textContent=m||'';p.className=m?('on'+(st.off?' warn':'')):''};
    addEventListener('online',()=>{st.off=false;draw()});addEventListener('offline',()=>{st.off=true;draw()});
    window.__fhPill=(t)=>{st.upd=t||'';draw()};draw();})()`;
  async function injectPill() { try { await win.webContents.insertCSS(PILL_CSS); await win.webContents.executeJavaScript(PILL_JS); } catch (e) { /* page may be mid-navigation */ } }
  const setPill = (t) => { try { win && win.webContents.executeJavaScript('window.__fhPill&&window.__fhPill(' + JSON.stringify(t) + ')'); } catch (e) { /* */ } };

  function setupUpdates() {
    const uc = readJson(path.join(userData, 'update-config.json'), null) || readJson(path.join(__dirname, '..', 'update-config.json'), { url: '' });
    if (!uc.url || !app.isPackaged) { log('updates off (' + (!uc.url ? 'no url' : 'not packaged') + ')'); return; }
    let autoUpdater;
    try { ({ autoUpdater } = require('electron-updater')); } catch (e) { log('electron-updater missing: ' + e.message); return; }
    autoUpdater.logger = { info: log, warn: log, error: log, debug() {} };
    autoUpdater.setFeedURL({ provider: 'generic', url: uc.url });
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true; // installs only when the app is closed, never mid-shift
    autoUpdater.on('download-progress', () => setPill('فيه تحديث جديد بينزل في الخلفية...'));
    autoUpdater.on('update-downloaded', (i) => setPill('التحديث ' + i.version + ' جاهز · هيتثبت لما تقفل البرنامج'));
    autoUpdater.on('error', (e) => log('update error: ' + (e && e.message)));
    const check = () => autoUpdater.checkForUpdates().catch((e) => log('check failed: ' + e.message));
    setTimeout(check, 20000); setInterval(check, 4 * 60 * 60 * 1000);
  }

  async function createWindow() {
    if (cfg.roleChoice) {
      role = readJson(rolePath, null);
      if (!role || (role.mode === 'client' && !role.serverUrl)) {
        role = await askRole();
        if (!role) { quitting = true; app.quit(); return; }
        writeJson(rolePath, role);
      }
    }
    const clientMode = !!(cfg.roleChoice && role.mode === 'client');
    if (clientMode) {
      log('client mode -> ' + role.serverUrl);
    } else {
    prepareData();
    startServer();
    try { await waitForPort(cfg.port); } catch (e) {
      log('start failed: ' + e.message);
      dialog.showErrorBox(cfg.title, 'البرنامج مفتحش. اقفله وافتحه تاني. لو اتكرر، ابعتلنا الملف: ' + path.join(logsDir, 'server.log'));
      quitting = true; app.quit(); return;
    }
    markGood();
    }
    win = new BrowserWindow({ ...(ICONP ? { icon: ICONP } : {}), width: cfg.width || 1366, height: cfg.height || 860, minWidth: 900, minHeight: 640, backgroundColor: cfg.bg || '#F3EEE2', title: cfg.title, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith('http://127.0.0.1:' + cfg.port) && !url.startsWith('http://localhost:' + cfg.port) && !(role.mode === 'client' && role.serverUrl && url.startsWith(role.serverUrl))) { shell.openExternal(url); return { action: 'deny' }; } return { action: 'allow' }; });
    win.webContents.on('did-finish-load', injectPill);
    if (clientMode) {
      const base = role.serverUrl;
      win.webContents.on('did-fail-load', (e, code, d, u, isMain) => { if (isMain && code !== -3) win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<meta charset="utf-8"><body dir="rtl" style="font-family:system-ui;background:#F3EEE2;padding:40px"><h2>مش قادر أوصل لسيرفر الفرع</h2><p>اتأكد إن جهاز السيرفر شغال وإن الشبكة شغالة، وهحاول تاني لوحدي.</p><p dir="ltr">' + base + '</p><p><small>لتغيير الجهاز: امسح الملف branch-role.json من فولدر البيانات.</small></p><script>setTimeout(()=>location="' + base + '/",8000)</script>')); });
      win.loadURL(base + '/');
    } else win.loadURL('http://127.0.0.1:' + cfg.port + '/');
    setupUpdates();
  }

  Menu.setApplicationMenu(null);
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('before-quit', () => { quitting = true; if (server) server.kill(); });
  app.on('window-all-closed', () => app.quit());
}

module.exports = { run, backupDb, restoreDb };
