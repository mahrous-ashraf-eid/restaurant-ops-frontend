'use strict';
// Simulates a ZKTeco device pushing attendance over ADMS, exactly like real hardware:
//   GET  /iclock/cdata?SN=...  (handshake)
//   POST /iclock/cdata?SN=...&table=ATTLOG  (tab-separated logs)
// Usage: node scripts/simulate-device.js [--sn ZK-DEMO-B11] [--date 2026-11-25] [--url http://localhost:4700]
const { db } = require('../src/db');
const { hmToMin, minToHm, weekdayOf } = require('../src/util');

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  if (k.includes('=')) { const [kk, vv] = k.split('='); args[kk] = vv; }
  else { args[k] = argv[i + 1]; i++; }
}
const BASE = args.url || 'http://localhost:4700';
const SN = args.sn || 'ZK-DEMO-B11';
const DATE = args.date || new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

// Deterministic PRNG keyed by (employee id, date): rerunning the simulator for the
// same date reproduces the exact same punch lines, and the server's natural-key
// dedupe (employee_code + ts + type) collapses them instead of duplicating.
function seededRand(key) {
  let h = 2166136261;
  const s = String(key);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h = Math.imul(h ^ (h >>> 13), 1103515245) + 12345 >>> 0; return h / 4294967296; };
}
function jitter(rand, min, spread) { return min + Math.floor(rand() * spread); }

async function main() {
  const dev = db.prepare('SELECT * FROM devices WHERE serial=?').get(SN);
  if (!dev) { console.error('device not found:', SN); process.exit(1); }
  // handshake
  const hs = await fetch(`${BASE}/iclock/cdata?SN=${SN}&options=all`);
  console.log('handshake:', hs.status, (await hs.text()).split('\n')[0]);

  const emps = db.prepare(`SELECT e.*, s.start_time, s.end_time FROM employees e
    JOIN employee_shifts es ON es.employee_id=e.id AND es.weekday=?
    JOIN shifts s ON s.id=es.shift_id WHERE e.branch_id=? AND e.status='active'`).all(weekdayOf(DATE), dev.branch_id);

  const lines = [];
  for (const e of emps) {
    const rand = seededRand(`${e.id}:${DATE}`);
    const start = hmToMin(e.start_time), end = hmToMin(e.end_time);
    if (rand() < 0.1) continue; // ~10% absent
    const inMin = jitter(rand, start - 10, 45); // some early, some late
    const overnight = end <= start;
    const outMin = jitter(rand, end + (overnight ? 1440 : 0) + 5, 90); // some OT
    lines.push(`${e.id}\t${DATE} ${minToHm(inMin)}:00\t1\t0\t0`);
    if (rand() < 0.4) { // a break
      const bs = jitter(rand, start + 240, 30);
      lines.push(`${e.id}\t${DATE} ${minToHm(bs)}:00\t1\t2\t0`);
      lines.push(`${e.id}\t${DATE} ${minToHm(bs + 45)}:00\t1\t3\t0`);
    }
    const outDay = overnight && outMin >= 1440
      ? new Date(new Date(DATE + 'T12:00:00Z').getTime() + 86400000).toISOString().slice(0, 10) : DATE;
    lines.push(`${e.id}\t${outDay} ${minToHm(outMin)}:00\t1\t1\t0`);
  }
  const body = lines.join('\n');
  const res = await fetch(`${BASE}/iclock/cdata?SN=${SN}&table=ATTLOG`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body,
  });
  console.log('ATTLOG push:', res.status, await res.text(), `(${lines.length} lines for ${emps.length} employees)`);
}

main().catch(e => { console.error(e); process.exit(1); });
