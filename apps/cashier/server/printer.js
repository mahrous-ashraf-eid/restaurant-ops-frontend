// Print queue with station routing, retry and failure handling.
//
// Stations: receipt (customer bill at the cashier), kitchen, bar. Each maps to
// a network printer host:port (usually TCP 9100) from settings; an empty host
// disables that station. Every job is a ready ESC/POS byte stream stored in
// print_jobs, so reprints are byte-identical and survive a restart.
//
// Failure handling: a job is retried up to 6 times with a widening gap, then
// marked failed. Failed jobs stay listed in Settings with their error and a
// manual retry button. Printing never blocks or fails a sale.

import net from 'net';
import { db, getSetting } from './db.js';
import { receiptTicket, stationTicket, captainTicket, testTicket, cancelTicket } from './escpos.js';
import { loadMethodLabels } from './modifiers.js';
import failures from '../../../shared/failures.cjs';

export const STATIONS = ['receipt', 'captain', 'kitchen', 'bar'];

// Named printers (Settings > Printers). A job station is either a fixed one (receipt, kitchen, bar: the old
// single-IP settings, still the fallback) or 'p:<id>' for a printer added by name.
export const PRINTER_TYPES = ['receipt', 'kitchen', 'office'];
export function stationHost(station) {
  if (String(station).startsWith('p:')) {
    const r = db.prepare('SELECT host, port, active FROM printers WHERE id=?').get(Number(String(station).slice(2)));
    if (!r || !r.active || !r.host) return '';
    return `${r.host}:${r.port || 9100}`;
  }
  return (getSetting(`printer_${station}_host`) || '').trim();
}
const STATION_LABELS = { receipt: 'الكاشير', captain: 'الكابتن', kitchen: 'المطبخ', bar: 'البار' };
function stationLabel(st) {
  if (String(st).startsWith('p:')) { const r = db.prepare('SELECT name FROM printers WHERE id=?').get(Number(String(st).slice(2))); return r ? r.name : 'المطبخ'; }
  return STATION_LABELS[st] || String(st);
}
function itemStation(it) {
  if (it.cat_printer_id) { const r = db.prepare("SELECT id FROM printers WHERE id=? AND active=1 AND type='kitchen'").get(Number(it.cat_printer_id)); if (r) return 'p:' + r.id; }
  return it.cat_station || 'kitchen';
}
const isTicketStation = (st) => String(st).startsWith('p:') || STATIONS.slice(1).includes(st);

export function initPrintTables() {
  db.exec(`CREATE TABLE IF NOT EXISTS print_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    station TEXT NOT NULL,
    kind TEXT NOT NULL,
    receipt_no TEXT,
    payload BLOB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    branch TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    sent_at TEXT
  )`);
  try { db.exec("ALTER TABLE categories ADD COLUMN station TEXT NOT NULL DEFAULT 'kitchen'"); } catch (e) { /* column exists */ }
  db.exec(`CREATE TABLE IF NOT EXISTS printers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    host TEXT NOT NULL DEFAULT '',
    port INTEGER NOT NULL DEFAULT 9100,
    type TEXT NOT NULL CHECK (type IN ('receipt','kitchen','office')),
    active INTEGER NOT NULL DEFAULT 1,
    branch TEXT
  )`);
  try { db.exec('ALTER TABLE categories ADD COLUMN printer_id INTEGER'); } catch (e) { /* column exists */ }
  try { db.exec('ALTER TABLE users ADD COLUMN receipt_printer_id INTEGER'); } catch (e) { /* column exists */ }
}

export function enqueuePrint(station, kind, receiptNo, buf, branch) {
  // v3.61: مفيش طابعة مضبوطة للوجهة = الفشل لازم يبان. بنسجّل صف ظاهر بدل ما نتخطى بصمت،
  // والكاشير بيشوف تنبيه على الشاشة وعدّاد في الإعدادات مع زرار إعادة محاولة.
  if (!stationHost(station)) {
    const label = stationLabel(station);
    const msg = 'مفيش طابعة مضبوطة للوجهة: ' + label;
    try {
      db.prepare("INSERT INTO print_jobs (station, kind, receipt_no, payload, status, last_error, branch) VALUES (?,?,?,?,'skipped',?,?)")
        .run(station, kind, receiptNo, buf, msg, branch || null);
      console.warn('print-skipped:', msg, receiptNo || '');
      try { failures.record('cashier', 'print_skipped', msg + (receiptNo ? ' · ' + receiptNo : ''), 'printer.enqueue'); } catch (_) {}
    } catch (e) { console.error('print-skip log failed:', e.message); }
    return null;
  }
  const r = db.prepare('INSERT INTO print_jobs (station, kind, receipt_no, payload, branch) VALUES (?,?,?,?,?)')
    .run(station, kind, receiptNo, buf, branch || null);
  setTimeout(() => dispatchPrint().catch(() => {}), 50);
  return r.lastInsertRowid;
}

// v3.61: ملخّص مشاكل الطباعة للكاشير — متخطاة (مفيش طابعة) + فاشلة. بيتقرأ من الشاشة.
export function printWarnings(minutes = 60) {
  try {
    const rows = db.prepare(`SELECT id, station, kind, receipt_no, status, last_error, created_at FROM print_jobs
      WHERE (status IN ('skipped','failed') OR (status='pending' AND last_error IS NOT NULL)) AND created_at >= datetime('now','localtime','-' || ? || ' minutes')
      ORDER BY id DESC LIMIT 30`).all(Number(minutes) || 60);
    return { count: rows.length, skipped: rows.filter(r => r.status === 'skipped').length, failed: rows.filter(r => r.status === 'failed').length,
      rows: rows.map(r => ({ ...r, label: stationLabel(r.station) })) };
  } catch (e) { return { count: 0, skipped: 0, failed: 0, rows: [] }; }
}

// v3.85: زرار «أعد المحاولة» كان بيقرا الملخص وبيعرض رسالة بس — مفيش أي إعادة إرسال.
// الوظيفة دي بتعيد جدولة كل التيكيتات المتخطاة/الفاشلة في نفس النافذة اللي العدّاد بيعرضها
// (الـpayload محفوظ بايت-بايت في print_jobs)، فالطابعة اللي اتضبطت بعدين بتطبع اللي فات.
export function requeueFailed(minutes = 60) {
  const rows = db.prepare(`SELECT id FROM print_jobs
    WHERE (status IN ('skipped','failed') OR (status='pending' AND last_error IS NOT NULL))
      AND created_at >= datetime('now','localtime','-' || ? || ' minutes')`).all(Number(minutes) || 60);
  let n = 0;
  for (const r of rows) n += db.prepare("UPDATE print_jobs SET status='pending', attempts=0, last_error=NULL, sent_at=NULL WHERE id=?").run(r.id).changes;
  if (n) setTimeout(() => dispatchPrint().catch(() => {}), 50);
  return n;
}

// Print flow (user-specified): when an order is FIRED to the kitchen, only the
// station tickets print (items/qty/table, never prices; an optional
// preliminary check on the receipt printer is a separate manual action). When
// the order is PAID, only the customer receipt prints on the cashier printer.
// v3.73: بيانات العرض بتتطبع على التيكيت بس لو القاعدة لسه فيها بيانات مزروعة (demo_mode مش متصفّر)
export function demoActiveNow() {
  const m = getSetting('demo_mode');
  if (m === '0') return false;
  if (m === '1') return true;
  return /نسخة تجريبية/.test(String(getSetting('store_name_ar') || ''));
}

export function printReceipt(order, settings, branchName, userId) {
  let rst = 'receipt';
  if (userId) { const u = db.prepare('SELECT receipt_printer_id AS pid FROM users WHERE id=?').get(userId); if (u && u.pid) { const r = db.prepare("SELECT id FROM printers WHERE id=? AND active=1 AND type='receipt'").get(u.pid); if (r) rst = 'p:' + r.id; } }
  const rc = enqueuePrint(rst, 'receipt', order.receipt_no, receiptTicket(order, settings, branchName, loadMethodLabels(db), demoActiveNow()), order.branch);
  return rc ? [rc] : [];
}

// v3.57: وجهة تيكيت الكابتن — طابعة مسمّاة لو اتاختارت في الإعدادات، وإلا الـ IP الثابت printer_captain_host.
export function captainStation() {
  const p = String(getSetting('captain_printer') || '').trim();
  if (/^p:\d+$/.test(p)) {
    const r = db.prepare("SELECT id, active, host FROM printers WHERE id=?").get(Number(p.slice(2)));
    if (r && r.active && r.host) return p;
  }
  return 'captain';
}

// v3.57: تيكيت الكابتن يتطبع لحظة إرسال الطلب — منفصل عن تذاكر المطبخ وعن ريسيت الحساب اللي بيتطبع عند الدفع.
export function printCaptainTicket(order, branchName) {
  const st = captainStation();
  const id = enqueuePrint(st, 'captain_ticket', order.receipt_no, captainTicket(order, order.items || [], 'الكابتن', loadMethodLabels(db), demoActiveNow()), order.branch || branchName);
  return id ? [id] : [];
}

export function printStationTickets(order) {
  const jobs = [];
  const byStation = {};
  for (const it of order.items) {
    const st = itemStation(it);
    (byStation[st] = byStation[st] || []).push(it);
  }
  for (const [st, items] of Object.entries(byStation)) {
    if (!isTicketStation(st)) continue;
    const id = enqueuePrint(st, `${st}_ticket`, order.receipt_no, stationTicket(order, items, stationLabel(st), loadMethodLabels(db)), order.branch);
    if (id) jobs.push(id);
  }
  return jobs;
}

// reprint keeps the old full set (receipt + station tickets)
export function printOrder(order, settings, branchName, userId) {
  return [...printReceipt(order, settings, branchName, userId), ...printStationTickets(order)];
}

// Cancel tickets: one per station that had items, so the kitchen/bar stop
// working a voided order even if they already started.
export function printCancel(order, reason) {
  const jobs = [];
  const byStation = {};
  for (const it of order.items || []) {
    const st = itemStation(it);
    (byStation[st] = byStation[st] || []).push(it);
  }
  for (const [st, items] of Object.entries(byStation)) {
    if (!isTicketStation(st)) continue;
    const id = enqueuePrint(st, 'cancel', order.receipt_no, cancelTicket({ ...order, items }, reason, stationLabel(st)), order.branch);
    if (id) jobs.push(id);
  }
  return jobs;
}

async function sendBuffer(host, buf, timeoutMs = 4000) {
  const [h, p] = host.split(':');
  return new Promise((resolve, reject) => {
    const sock = new net.Socket();
    const to = setTimeout(() => { sock.destroy(); reject(new Error('timeout')); }, timeoutMs);
    sock.connect(Number(p) || 9100, h, () => {
      sock.write(buf, (err) => {
        clearTimeout(to);
        sock.end();
        err ? reject(err) : resolve();
      });
    });
    sock.on('error', (e) => { clearTimeout(to); reject(e); });
  });
}

let dispatching = false;
export async function dispatchPrint() {
  if (dispatching) return { skipped: true };
  dispatching = true;
  const results = [];
  try {
    const jobs = db.prepare(`
      SELECT pj.* FROM print_jobs pj
      WHERE pj.status IN ('pending','sending') AND pj.attempts < 6
        AND (pj.last_error IS NULL OR pj.attempts = 0
             OR datetime(pj.created_at, '+' || (pj.attempts * 20) || ' seconds') <= datetime('now','localtime'))
      ORDER BY pj.id LIMIT 10`).all();
    for (const job of jobs) {
      const host = stationHost(job.station);
      if (!host) { db.prepare("UPDATE print_jobs SET status='failed', last_error='no host configured' WHERE id=?").run(job.id); continue; }
      db.prepare("UPDATE print_jobs SET status='sending', attempts=attempts+1 WHERE id=?").run(job.id);
      try {
        await sendBuffer(host, job.payload);
        db.prepare("UPDATE print_jobs SET status='sent', last_error=NULL, sent_at=datetime('now','localtime') WHERE id=?").run(job.id);
        results.push({ id: job.id, ok: true });
      } catch (e) {
        const attempts = db.prepare('SELECT attempts FROM print_jobs WHERE id=?').get(job.id).attempts;
        const status = attempts >= 6 ? 'failed' : 'pending';
        db.prepare('UPDATE print_jobs SET status=?, last_error=? WHERE id=?').run(status, String(e.message || e).slice(0, 200), job.id);
        results.push({ id: job.id, ok: false, error: e.message });
      }
    }
  } finally { dispatching = false; }
  // load finding: a rush queued more than one batch of 10 and the rest waited for the 5s timer (2 tickets/s). Drain at once.
  if (results.some(r => r.ok) && db.prepare("SELECT 1 FROM print_jobs WHERE status='pending' AND attempts = 0 LIMIT 1").get()) setImmediate(() => dispatchPrint().catch(() => {}));
  return { results };
}

export function startPrintDispatcher() {
  const t = setInterval(() => { dispatchPrint().catch(() => {}); }, 5000);
  t.unref?.();
  return t;
}

export { testTicket };
