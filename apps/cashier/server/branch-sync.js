// Branch master -> other apps. The cashier owns the branch list; when the owner adds, closes or reopens a branch,
// a signed event is pushed to every app listed in BRANCH_SYNC_TARGETS (JSON: [{"app":"ledger","url":"http://127.0.0.1:4800"}, ...]).
// Signature: HMAC-SHA256 over `${ts}.${action}.${slug}.${name_ar}` with BRANCH_SYNC_SECRET (shared per installation, set in env; never committed).
// Failed pushes stay in branch_sync_outbox and are retried every minute. With no secret or no targets nothing is sent.
import crypto from 'node:crypto';
import { db } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS branch_sync_outbox (id INTEGER PRIMARY KEY, event_id TEXT, app TEXT, url TEXT, payload TEXT, attempts INTEGER DEFAULT 0, done INTEGER DEFAULT 0, last_error TEXT, created_at TEXT DEFAULT (datetime('now')))`);

const targets = () => { try { const t = JSON.parse(process.env.BRANCH_SYNC_TARGETS || '[]'); return Array.isArray(t) ? t.filter(x => x && x.app && /^https?:\/\//.test(x.url || '')) : []; } catch { return []; } };
export const signBranch = (secret, ts, action, slug, nameAr) => crypto.createHmac('sha256', secret).update(`${ts}.${action}.${slug}.${nameAr || ''}`).digest('hex');

export function queueBranchEvent(action, b) {
  const secret = process.env.BRANCH_SYNC_SECRET || ''; const ts = Date.now();
  if (secret.length < 16 || !targets().length) return 0;
  const event_id = `branch:${b.code}:${action}:${ts}`;
  const payload = { event_id, action, slug: b.code, name_ar: b.name_ar || '', name_en: b.name_en || '', currency: b.currency || 'EGP', ts };
  const ins = db.prepare('INSERT INTO branch_sync_outbox (event_id, app, url, payload) VALUES (?,?,?,?)');
  for (const t of targets()) ins.run(event_id, t.app, t.url.replace(/\/$/, ''), JSON.stringify(payload));
  setImmediate(flushBranchEvents); return targets().length;
}

let busy = false;
export async function flushBranchEvents() {
  if (busy) return; busy = true;
  try {
    const secret = process.env.BRANCH_SYNC_SECRET || '';
    if (secret.length < 16) return;
    const rows = db.prepare('SELECT * FROM branch_sync_outbox WHERE done = 0 AND attempts < 50 ORDER BY id LIMIT 50').all();
    for (const r of rows) {
      const p = JSON.parse(r.payload);
      try {
        const res = await fetch(r.url + '/api/events/branch', { method: 'POST', signal: AbortSignal.timeout(5000), headers: { 'content-type': 'application/json', 'x-fh-ts': String(p.ts), 'x-fh-sig': signBranch(secret, p.ts, p.action, p.slug, p.name_ar) }, body: JSON.stringify(p) });
        if (res.ok) db.prepare('UPDATE branch_sync_outbox SET done = 1, attempts = attempts + 1 WHERE id = ?').run(r.id);
        else db.prepare('UPDATE branch_sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run('HTTP ' + res.status, r.id);
      } catch (e) { db.prepare('UPDATE branch_sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(String(e.message).slice(0, 120), r.id); }
    }
  } finally { busy = false; }
}
setInterval(flushBranchEvents, 60000).unref();
