// Table QR "call the waiter": admin makes one QR per table, customer scans and taps a button,
// the tablet/cashier gets a bell notification. No customer data is collected.
import crypto from 'crypto';

const KINDS = ['waiter', 'bill', 'help'];
const ALL_KINDS = ['waiter', 'bill', 'help', 'order'];
const KIND_AR = { waiter: 'عايز الويتر', bill: 'عايز الحساب', help: 'محتاج مساعدة', order: 'طلب جديد من الموبايل' };
const KIND_EN = { waiter: 'Waiter please', bill: 'Bill please', help: 'Need help', order: 'New phone order' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOKEN_RE = /^[a-f0-9]{24}$/;

export function initTableQr(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS table_qr (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      table_id INTEGER,
      branch TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS table_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      qr_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      branch TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('waiter','bill','help')),
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','seen','done')),
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      seen_at TEXT, seen_by TEXT, done_at TEXT, done_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_table_calls_open ON table_calls (branch, status);
  `);
  // older databases only allowed waiter/bill/help: rebuild once so 'order' is accepted, keeping every row
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='table_calls'").get()?.sql || '';
  if (!sql.includes("'order'")) {
    db.exec(`
      BEGIN;
      ALTER TABLE table_calls RENAME TO table_calls_old;
      CREATE TABLE table_calls (
        id INTEGER PRIMARY KEY AUTOINCREMENT, qr_id INTEGER NOT NULL, label TEXT NOT NULL, branch TEXT,
        kind TEXT NOT NULL CHECK (kind IN ('waiter','bill','help','order')),
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','seen','done')),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        seen_at TEXT, seen_by TEXT, done_at TEXT, done_by TEXT, note TEXT
      );
      INSERT INTO table_calls (id, qr_id, label, branch, kind, status, created_at, seen_at, seen_by, done_at, done_by)
        SELECT id, qr_id, label, branch, kind, status, created_at, seen_at, seen_by, done_at, done_by FROM table_calls_old;
      DROP TABLE table_calls_old;
      CREATE INDEX IF NOT EXISTS idx_table_calls_open ON table_calls (branch, status);
      COMMIT;
    `);
  }
}

// Public part: the only routes a customer's phone ever needs. It can be mounted on a second, public-only port
// (TABLE_PUBLIC_PORT) so a tunnel can expose these and nothing else of the cashier.
export function mountTableQrPublic(app, db, { rateCheck, notify, orderingUrl, fhKey }) {
  const newCall = (row, kind, note) => {
    const open = db.prepare("SELECT id FROM table_calls WHERE qr_id = ? AND kind = ? AND status != 'done'").get(row.id, kind);
    if (open && kind !== 'order') return { repeat: true };
    db.prepare('INSERT INTO table_calls (qr_id, label, branch, kind, note) VALUES (?,?,?,?,?)').run(row.id, row.label, row.branch, kind, note || null);
    try { notify && notify(row.branch, { title: row.label, body: KIND_AR[kind] + (note ? ' ' + note : ''), tag: 'tc-' + row.id + '-' + kind }); } catch { }
    return {};
  };
  const orderLink = (row) => {
    if (!orderingUrl) return '';
    try {
      const u = new URL(orderingUrl);
      u.searchParams.set('branch', row.branch || ''); u.searchParams.set('table', row.label);
      return u.toString();
    } catch { return ''; }
  };
  // ---- public (customer phone): no login, no /api prefix, unguessable 96-bit token ----
  app.get('/t/call.js', (req, res) => {
    res.type('application/javascript').setHeader('Cache-Control', 'no-cache');
    res.send(PAGE_JS);
  });
  app.get('/t/:token', (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex');
    const row = TOKEN_RE.test(req.params.token) ? db.prepare('SELECT * FROM table_qr WHERE token = ? AND active = 1').get(req.params.token) : null;
    if (!row) return res.status(404).type('html').send(pageShell('', '<div class="box"><h1>الرابط ده مش شغال</h1><p>اطلب من الويتر مساعدة.<br>This link is not active. Please ask a waiter.</p></div>'));
    res.type('html').send(pageShell(row.token, `<div class="box"><div class="tag">${esc(row.label)}</div>
      <h1>محتاج حاجة؟ <span dir="ltr">Need something?</span></h1>
      <button class="act" data-k="waiter"><b>نادي الويتر</b><small>Call the waiter</small></button>
      <button class="act" data-k="bill"><b>عايز الحساب</b><small>Ask for the bill</small></button>
      <button class="act" data-k="help"><b>مساعدة تانية</b><small>Other help</small></button>
      ${orderLink(row) ? `<a class="act ord" href="${esc(orderLink(row))}"><b>اطلب بنفسك</b><small>Order from your phone</small></a>` : ''}
      <p id="msg" role="status"></p></div>`));
  });
  app.post('/t/:token/call', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.ip || 'local';
    if (!rateCheck('tqr-ip:' + ip, 60, 600_000) || !rateCheck('tqr:' + req.params.token.slice(0, 24) + ip, 8, 600_000)) return res.status(429).json({ error: 'wait' });
    const row = TOKEN_RE.test(req.params.token) ? db.prepare('SELECT * FROM table_qr WHERE token = ? AND active = 1').get(req.params.token) : null;
    if (!row) return res.status(404).json({ error: 'inactive' });
    const kind = req.body && req.body.kind;
    if (!KINDS.includes(kind)) return res.status(400).json({ error: 'bad kind' });
    const r = newCall(row, kind);
    res.json(r.repeat ? { ok: true, repeat: true } : { ok: true }); // already calling: do not pile up duplicates
  });
  // the ordering store tells us a table order arrived (shared key, same as the other app links)
  app.post('/t/order-ping', (req, res) => {
    const key = fhKey || process.env.FH_SHARED_KEY || '';
    const got = String(req.headers['x-fh-key'] || '');
    if (!key || key === 'CHANGE_ME' || got.length !== key.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key))) return res.status(401).json({ error: 'bad key' });
    const branch = String(req.body?.branch || ''), label = cleanLabelPub(req.body?.table);
    const row = db.prepare('SELECT * FROM table_qr WHERE branch = ? AND lower(label) = lower(?) AND active = 1').get(branch, label);
    if (!row) return res.status(404).json({ error: 'unknown table' });
    const code = String(req.body?.code || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);
    newCall(row, 'order', code ? '#' + code : '');
    res.json({ ok: true });
  });
}
const cleanLabelPub = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);

export function mountTableQr(app, db, { audit, canPerm, rateCheck, notify, orderingUrl, fhKey }) {
  const newToken = () => crypto.randomBytes(12).toString('hex');
  const sameBranch = (req, row) => req.user.role === 'owner' || row.branch === req.user.branch;
  const needManage = (req, res) => {
    if (!canPerm(req.user, ['tables_manage'])) { res.status(403).json({ error: 'missing permission: tables_manage' }); return false; }
    return true;
  };
  const cleanLabel = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);

  // ---- staff (login required by the /api gate) ----
  app.get('/api/table-qr/config', (req, res) => {
    if (!needManage(req, res)) return;
    res.json({ public_base: process.env.PUBLIC_BASE_URL || '', ordering_url: orderingUrl || '', gateway_port: Number(process.env.TABLE_PUBLIC_PORT) || null });
  });
  app.get('/api/table-qr', (req, res) => {
    if (!needManage(req, res)) return;
    const rows = req.user.role === 'owner'
      ? db.prepare('SELECT * FROM table_qr ORDER BY id').all()
      : db.prepare('SELECT * FROM table_qr WHERE branch = ? ORDER BY id').all(req.user.branch);
    res.json(rows);
  });
  app.post('/api/table-qr', (req, res) => {
    if (!needManage(req, res)) return;
    const label = cleanLabel(req.body && req.body.label);
    if (!label) return res.status(400).json({ error: 'name required' });
    if (db.prepare('SELECT id FROM table_qr WHERE branch = ? AND lower(label) = lower(?)').get(req.user.branch, label)) return res.status(409).json({ error: 'name already used' });
    const n = db.prepare('SELECT count(*) c FROM table_qr WHERE branch = ?').get(req.user.branch).c;
    if (n >= 300) return res.status(400).json({ error: 'too many codes' });
    const tid = Number(req.body && req.body.table_id) || null;
    const r = db.prepare('INSERT INTO table_qr (token, label, table_id, branch, created_by) VALUES (?,?,?,?,?)').run(newToken(), label, tid, req.user.branch, req.user.name || null);
    audit(req, 'tableqr.create', label);
    res.json(db.prepare('SELECT * FROM table_qr WHERE id = ?').get(r.lastInsertRowid));
  });
  app.put('/api/table-qr/:id', (req, res) => {
    if (!needManage(req, res)) return;
    const row = db.prepare('SELECT * FROM table_qr WHERE id = ?').get(Number(req.params.id));
    if (!row || !sameBranch(req, row)) return res.status(404).json({ error: 'not found' });
    const b = req.body || {};
    const label = b.label !== undefined ? cleanLabel(b.label) : row.label;
    if (!label) return res.status(400).json({ error: 'name required' });
    if (label.toLowerCase() !== row.label.toLowerCase() && db.prepare('SELECT id FROM table_qr WHERE branch = ? AND lower(label) = lower(?)').get(row.branch, label)) return res.status(409).json({ error: 'name already used' });
    const active = b.active !== undefined ? (b.active ? 1 : 0) : row.active;
    const token = b.regenerate ? newToken() : row.token;
    db.prepare('UPDATE table_qr SET label = ?, active = ?, token = ? WHERE id = ?').run(label, active, token, row.id);
    audit(req, b.regenerate ? 'tableqr.regenerate' : 'tableqr.update', label);
    res.json(db.prepare('SELECT * FROM table_qr WHERE id = ?').get(row.id));
  });
  app.delete('/api/table-qr/:id', (req, res) => {
    if (!needManage(req, res)) return;
    const row = db.prepare('SELECT * FROM table_qr WHERE id = ?').get(Number(req.params.id));
    if (!row || !sameBranch(req, row)) return res.status(404).json({ error: 'not found' });
    db.prepare('DELETE FROM table_qr WHERE id = ?').run(row.id);
    db.prepare("UPDATE table_calls SET status = 'done', done_at = datetime('now','localtime'), done_by = 'system' WHERE qr_id = ? AND status != 'done'").run(row.id);
    audit(req, 'tableqr.delete', row.label);
    res.json({ ok: true });
  });

  // any logged-in staff of the branch: the bell
  app.get('/api/table-calls', (req, res) => {
    db.prepare("UPDATE table_calls SET status = 'done', done_at = datetime('now','localtime'), done_by = 'auto' WHERE status != 'done' AND created_at < datetime('now','localtime','-12 hours')").run();
    const rows = db.prepare(`SELECT id, label, kind, status, created_at, seen_by, note,
        CAST((julianday('now','localtime') - julianday(created_at)) * 86400 AS INTEGER) AS age_s
      FROM table_calls WHERE branch = ? AND status != 'done' ORDER BY id`).all(req.user.branch);
    res.json(rows.map(r => ({ ...r, kind_ar: KIND_AR[r.kind], kind_en: KIND_EN[r.kind] })));
  });
  const step = (to) => (req, res) => {
    const row = db.prepare('SELECT * FROM table_calls WHERE id = ?').get(Number(req.params.id));
    if (!row || row.branch !== req.user.branch) return res.status(404).json({ error: 'not found' });
    if (to === 'seen') db.prepare("UPDATE table_calls SET status = 'seen', seen_at = datetime('now','localtime'), seen_by = ? WHERE id = ? AND status = 'new'").run(req.user.name || null, row.id);
    else db.prepare("UPDATE table_calls SET status = 'done', done_at = datetime('now','localtime'), done_by = ? WHERE id = ? AND status != 'done'").run(req.user.name || null, row.id);
    res.json({ ok: true });
  };
  app.post('/api/table-calls/:id/seen', step('seen'));
  app.post('/api/table-calls/:id/done', step('done'));
}

function pageShell(token, body) {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Nour El Bahr</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F3EEE2;color:#123;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;padding:18px}
.box{width:100%;max-width:420px;background:#fff;border-radius:20px;padding:24px 20px;box-shadow:0 8px 30px rgba(0,0,0,.12);text-align:center}
.tag{display:inline-block;background:#0f4a33;color:#fff;font-weight:800;font-size:1.3rem;padding:8px 22px;border-radius:999px;margin-bottom:14px}
h1{font-size:1.3rem;margin:0 0 16px}h1 span{display:block;font-size:.9rem;color:#777;font-weight:600}
.act{display:block;text-align:center;width:100%;margin:0 0 12px;padding:16px;border:0;border-radius:14px;background:#0f4a33;color:#fff;font-size:1.15rem;cursor:pointer}
.act.ord{background:#c4551d;text-decoration:none}
.act small{display:block;opacity:.8;font-size:.82rem;margin-top:2px}.act:disabled{background:#9aa;cursor:default}
#msg{min-height:1.6em;font-weight:800;color:#0f4a33;margin:6px 0 0}
</style></head><body data-t="${esc(token)}">${body}<script src="/t/call.js"></script></body></html>`;
}

const PAGE_JS = `(function(){
var t=document.body.getAttribute('data-t');if(!t)return;
var msg=document.getElementById('msg');
document.querySelectorAll('.act').forEach(function(b){b.addEventListener('click',function(){
 var k=b.getAttribute('data-k');b.disabled=true;
 fetch('/t/'+t+'/call',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:k})})
 .then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})})
 .then(function(x){
  if(x.ok){msg.innerHTML='تمام، الويتر جايلك دلوقتي<br><small dir="ltr">On its way</small>';setTimeout(function(){b.disabled=false},60000);}
  else{msg.innerHTML='استنى شوية وجرب تاني<br><small dir="ltr">Please wait a moment</small>';setTimeout(function(){b.disabled=false},8000);}
 }).catch(function(){msg.innerHTML='مفيش اتصال، نادي الويتر بإيدك<br><small dir="ltr">No connection</small>';b.disabled=false;});
});});
})();`;
