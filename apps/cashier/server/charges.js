// Tax and service rules per order type. Nothing is fixed in code: top management adds, edits, turns off and deletes the rules from the settings screen.
// tax: percent, VAT-inclusive (prices already include it), extracted from the food total after discount (never from the delivery fee or the service).
// service: percent of the food total after discount, or a fixed amount, added on top of the bill. No tax on it.
import { db, getSetting, setSetting } from './db.js';

export const CHARGE_TYPES = ['dine_in', 'delivery', 'takeaway'];
export const CHARGE_KINDS = ['tax', 'service'];
export const CHARGE_MODES = ['percent', 'fixed'];
const r2 = (n) => Math.round(n * 100) / 100;

export function initCharges() {
  db.exec(`CREATE TABLE IF NOT EXISTS charge_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_type TEXT NOT NULL, kind TEXT NOT NULL, name_ar TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'percent', value REAL NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
    updated_by TEXT, updated_at TEXT DEFAULT (datetime('now','localtime')))`);
  for (const c of ["ALTER TABLE orders ADD COLUMN vat_rate REAL", "ALTER TABLE orders ADD COLUMN service_amount REAL DEFAULT 0"]) { try { db.exec(c); } catch (e) { /* exists */ } }
  // first run only: dine-in keeps the VAT it already had (read from the old vat settings, not typed here); delivery and takeaway start with no tax and no service
  if (!getSetting('charges_seeded')) {
    const rate = Number(getSetting('vat_rate', '')) || 14, on = getSetting('vat_enabled', '1') === '1' ? 1 : 0;
    db.prepare("INSERT INTO charge_rules (order_type, kind, name_ar, mode, value, enabled, sort) VALUES ('dine_in','tax','ضريبة القيمة المضافة','percent',?,?,1)").run(rate, on);
    setSetting('charges_seeded', '1');
  }
}

export const listRules = () => db.prepare('SELECT * FROM charge_rules ORDER BY order_type, sort, id').all();

// food: food total after discount. Returns the VAT inside it, the service on top, and the tax rate shown on the receipt.
export function computeCharges(orderType, food) {
  const type = orderType === 'retail' ? 'takeaway' : orderType;
  const rules = db.prepare('SELECT * FROM charge_rules WHERE order_type = ? AND enabled = 1 ORDER BY sort, id').all(type);
  let vat = 0, service = 0, vatRate = 0;
  for (const r of rules) {
    if (r.kind === 'tax' && r.mode === 'percent' && r.value > 0) { vat = r2(vat + (food * r.value) / (100 + r.value)); vatRate = r2(vatRate + r.value); }
    else if (r.kind === 'service' && food > 0) service = r2(service + (r.mode === 'percent' ? (food * r.value) / 100 : r.value));
  }
  return { vat, service, vatRate };
}

export function validateRule(b, partial = false) {
  const out = {}; const bad = [];
  if (!partial || 'order_type' in b) { if (!CHARGE_TYPES.includes(b.order_type)) bad.push('order_type'); else out.order_type = b.order_type; }
  if (!partial || 'kind' in b) { if (!CHARGE_KINDS.includes(b.kind)) bad.push('kind'); else out.kind = b.kind; }
  if (!partial || 'name_ar' in b) { const n = String(b.name_ar || '').trim().slice(0, 40); if (!n) bad.push('name_ar'); else out.name_ar = n; }
  if (!partial || 'mode' in b) { if (!CHARGE_MODES.includes(b.mode)) bad.push('mode'); else out.mode = b.mode; }
  if (!partial || 'value' in b) { const v = typeof b.value === 'number' ? b.value : (typeof b.value === 'string' && b.value.trim() !== '' ? Number(b.value) : NaN); if (!Number.isFinite(v) || v < 0) bad.push('value'); else out.value = r2(v); }
  if ('enabled' in b) out.enabled = (b.enabled === true || b.enabled === 1 || b.enabled === '1') ? 1 : 0;
  if ('sort' in b) { const s = Math.floor(Number(b.sort)); if (!Number.isFinite(s) || s < 0 || s > 999) bad.push('sort'); else out.sort = s; }
  const mode = out.mode, kind = out.kind;
  if (kind === 'tax' && mode === 'fixed') bad.push('mode'); // tax is a percentage only
  if (mode === 'percent' && out.value !== undefined && out.value > 100) bad.push('value');
  if (out.value !== undefined && out.value > 100000) bad.push('value');
  return { out, bad: [...new Set(bad)] };
}
