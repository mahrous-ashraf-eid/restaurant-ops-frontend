#!/usr/bin/env node
// Mock of the Nour El Bahr warehouse feed contract (warehouse-0.1-demo) for testing consumers.
// Implements: GET /api/feed, GET /api/stock with X-FH-Key auth (401 wrong key, 403 anything else).
// Usage: node scripts/fh-warehouse-mock.mjs [port]   (default 3007)
// Env: WH_KEY_CASHIER (consumer key, default demo-wh-cashier-key), WH_MOCK_FAIL=1 to simulate down later via /__toggle
import http from 'http';

const PORT = Number(process.argv[2] || 3007);
const KEYS = {
  cost: process.env.WH_KEY_COST || 'demo-wh-cost-key',
  owner: process.env.WH_KEY_OWNER || 'demo-wh-owner-key',
  accounts: process.env.WH_KEY_ACCOUNTS || 'demo-wh-accounts-key',
  cashier: process.env.WH_KEY_CASHIER || 'demo-wh-cashier-key',
};
const VALID = new Set(Object.values(KEYS));

const ITEMS = [
  { id: 1, name: 'بلطي', unit: 'كجم', category: 'أسماك', qty: 85, min_qty: 20, avg_cost: 78, value: 6630, low: false, nearest_expiry: daysFromNow(2), expired_qty: 0, perishable: true, lots: 3 },
  { id: 2, name: 'بوري', unit: 'كجم', category: 'أسماك', qty: 12, min_qty: 15, avg_cost: 95, value: 1140, low: true, nearest_expiry: daysFromNow(1), expired_qty: 0, perishable: true, lots: 2 },
  { id: 3, name: 'جمبري', unit: 'كجم', category: 'أسماك', qty: 0, min_qty: 5, avg_cost: 320, value: 0, low: true, nearest_expiry: null, expired_qty: 0, perishable: true, lots: 0 },
  { id: 4, name: 'أرز', unit: 'كجم', category: 'جاف', qty: 120, min_qty: 30, avg_cost: 32, value: 3840, low: false, nearest_expiry: null, expired_qty: 0, perishable: false, lots: 1 },
  { id: 7, name: 'طحينة', unit: 'كجم', category: 'جاف', qty: 4, min_qty: 5, avg_cost: 60, value: 240, low: true, nearest_expiry: daysFromNow(40), expired_qty: 0, perishable: false, lots: 1 },
  { id: 9, name: 'ليمون', unit: 'كجم', category: 'خضار', qty: 8, min_qty: 10, avg_cost: 25, value: 200, low: true, nearest_expiry: daysFromNow(-1), expired_qty: 2.5, perishable: true, lots: 2 },
  { id: 10, name: 'علب تغليف', unit: 'قطعة', category: 'تغليف', qty: 500, min_qty: 200, avg_cost: 3, value: 1500, low: false, nearest_expiry: null, expired_qty: 0, perishable: false, lots: 1 },
];
function daysFromNow(n) { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10); }

const TOTAL = ITEMS.reduce((s, i) => s + i.value, 0);
const ALERTS = [
  { type: 'low', severity: 'mid', item_id: 2, text: 'بوري: الرصيد 12 كجم أقل من الحد 15' },
  { type: 'low', severity: 'high', item_id: 3, text: 'جمبري: نفد من المخزن المركزي' },
  { type: 'low', severity: 'mid', item_id: 7, text: 'طحينة: الرصيد 4 كجم أقل من الحد 5' },
  { type: 'low', severity: 'mid', item_id: 9, text: 'ليمون: الرصيد 8 كجم أقل من الحد 10' },
  { type: 'expired', severity: 'high', item_id: 9, lot_id: 92, text: 'ليمون: 2.5 كجم منتهية الصلاحية (تُستبعد)' },
  { type: 'expiring', severity: 'mid', item_id: 2, lot_id: 88, text: 'بوري: تشغيلة تنتهي خلال يوم' },
];

function feed() {
  return {
    source: 'warehouse', version: 'warehouse-0.1-demo', demo: true,
    generated: new Date().toISOString(),
    central: { items: ITEMS, total_value: TOTAL },
    alerts: ALERTS,
    today: { receipts_value: 12600, issues_value: 3360, waste_value: 150 },
    month: {
      purchases_by_supplier: [
        { supplier: 'مزرعة الدلتا للأسماك', value: 8400 },
        { supplier: 'شركة البحر للتوريدات', value: 4200 },
      ],
      issues_by_branch: [{ branch: 'فرع ١', value: 3360 }],
      waste_by_reason: [{ reason: 'انتهاء صلاحية', value: 62.5 }],
      count_variance_cost: 87.5,
    },
    open_po: [
      { id: 'PO-101', supplier: 'مزرعة الدلتا للأسماك', status: 'open' },
      { id: 'PO-102', supplier: 'شركة البحر للتوريدات', status: 'partial' },
    ],
  };
}

let down = false;
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__toggle') { down = !down; res.writeHead(200); res.end(`down=${down}`); return; }
  if (down) { res.writeHead(503); res.end('warehouse demo down'); return; }
  const key = req.headers['x-fh-key'];
  if (!VALID.has(key)) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'bad key' })); return; }
  if (req.method !== 'GET' || !['/api/feed', '/api/stock'].includes(url.pathname)) {
    res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'read only' })); return;
  }
  const body = url.pathname === '/api/feed' ? feed() : { items: ITEMS, total_value: TOTAL };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}).listen(PORT, () => console.log(`warehouse mock (warehouse-0.1-demo contract) on http://localhost:${PORT} — POST/DELETE → 403, bad key → 401, toggle down: curl http://localhost:${PORT}/__toggle`));
