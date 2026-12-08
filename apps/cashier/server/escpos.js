// ESC/POS byte builder for 80mm thermal printers (Epson-compatible).
//
// Arabic: encoded as Windows-1256 single bytes (printers with Arabic firmware
// shape the glyphs themselves; ESC t selects the code page). Tickets are laid
// out as fixed-width columns, so visual order is produced by reversing token
// order per line. No glyph shaping is done in software: on printers WITHOUT
// Arabic firmware the text prints in isolated forms. For those, the desktop
// (Electron) print path through the OS driver is the recommended route —
// both paths are kept and labelled.
//
// Everything here is pure bytes: the same buffer goes to a network printer
// (TCP 9100), a USB printer (through the OS spooler) or the bundled virtual
// printer used for testing (scripts/fh-virtual-printer.mjs), which decodes
// CP1256 back to text to prove the stream.

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

let LOGO_RASTER = null;
try { ({ LOGO_RASTER } = await import('./logo-bitmap.js')); } catch { /* older checkout without the logo pack */ }

import { modifierLabel } from './modifiers.js';

// Windows-1256 encoding for the Arabic block + common punctuation.
const CP1256 = {};
(() => {
  for (let i = 0; i <= 0x15; i++) CP1256[0x0621 + i] = 0xc1 + i;      // ء..ض
  CP1256[0x00d7] = 0xd7;                                              // × (real CP1256 gap)
  for (let i = 0; i <= 3; i++) CP1256[0x0637 + i] = 0xd8 + i;         // ط..غ
  for (let i = 0; i <= 0x11; i++) CP1256[0x0641 + i] = 0xdd + i;      // ف..ْ
  CP1256[0x0640] = 0xdc;                                              // ـ
  CP1256[0x060c] = 0xc0; // ،
  CP1256[0x061b] = 0xbb; // ؛
  CP1256[0x061f] = 0xbf; // ؟
  for (let i = 0; i <= 9; i++) CP1256[0x0660 + i] = 0xb0 + i;         // ٠..٩
  for (let i = 0; i <= 9; i++) CP1256[0x06f0 + i] = 0xf0 + i;         // ۰..۹
  CP1256[0x0620] = 0x8f;
})();

export function encodeCP1256(str) {
  const out = [];
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp === 0x20a0) { out.push(0x3f); }
    else if (CP1256[cp] != null) out.push(CP1256[cp]);
    else out.push(0x3f); // '?'
  }
  return Buffer.from(out);
}

export function decodeCP1256(buf) {
  const rev = {};
  for (const [k, v] of Object.entries(CP1256)) rev[v] = String.fromCodePoint(Number(k));
  let s = '';
  for (const b of buf) s += b < 0x80 ? String.fromCharCode(b) : (rev[b] || '?');
  return s;
}

// Naive visual order: printers print left-to-right, so an Arabic line is
// emitted with its tokens reversed (numbers stay intact). No shaping.
export function toVisual(line) {
  const tokens = String(line).split(/(\s+)/);
  const hasArabic = /[؀-ۿ]/.test(line);
  if (!hasArabic) return line;
  const words = tokens.filter(t => t.trim() !== '');
  return words.reverse().join(' ');
}

// Two-column visual line: left cell (price) then padding then right cell (name),
// each cell already in visual order. Used by Builder.col().
export function columns(left, right, width = 42) {
  const l = toVisual(String(left)), r = toVisual(String(right));
  const space = Math.max(1, width - l.length - r.length);
  return l + ' '.repeat(space) + r;
}

class Builder {
  constructor() { this.parts = []; }
  raw(...bytes) { this.parts.push(Buffer.from(bytes)); return this; }
  text(line = '') { this.parts.push(encodeCP1256(toVisual(line))); this.raw(LF); return this; }
  frag(s) { this.parts.push(encodeCP1256(String(s))); return this; } // inline, no LF: for badge + number on one line
  line(s) { this.parts.push(encodeCP1256(String(s))); this.raw(LF); return this; } // pre-composed visual line, no reordering
  size3(on) { return this.raw(GS, 0x21, on ? 0x22 : 0x00); }
  band(line, width = 42) { // full-width black strip, white text (single-color thermal)
    const v = toVisual(line);
    this.inverse(true).bold(true);
    this.parts.push(encodeCP1256(v + ' '.repeat(Math.max(0, width - v.length))));
    this.raw(LF).inverse(false).bold(false);
    return this;
  }
  qr(data) { // ESC/POS GS ( k — QR model 2
    const d = Buffer.from(String(data), 'ascii');
    const len = d.length + 3;
    this.raw(GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x41, 0x32, 0x00);
    this.raw(GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x06);
    this.raw(GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31);
    this.raw(GS, 0x28, 0x6B, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30);
    this.parts.push(d);
    this.raw(GS, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30);
    this.raw(LF);
    return this;
  }
  col(left, right, width = 42) { this.parts.push(encodeCP1256(columns(left, right, width))); this.raw(LF); return this; }
  latin(line = '') { this.parts.push(Buffer.from(line, 'ascii')); this.raw(LF); return this; }
  init() { return this.raw(ESC, 0x40); }
  codepageArabic() { return this.raw(ESC, 0x74, 22); } // 22 = Windows-1256 on Epson Arabic models
  align(n) { return this.raw(ESC, 0x61, n); }          // 0 left, 1 center, 2 right
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  doubleSize(on) { return this.raw(GS, 0x21, on ? 0x11 : 0x00); }
  underline(on) { return this.raw(ESC, 0x2d, on ? 1 : 0); }
  inverse(on) { return this.raw(GS, 0x42, on ? 1 : 0); } // white-on-black badge on single-color paper
  bitmap(buf) { this.parts.push(buf); this.raw(LF); return this; }
  feed(n = 3) { return this.raw(ESC, 0x64, n); }
  cut() { return this.raw(GS, 0x56, 0x41, 0x03); }      // feed + partial cut
  divider(ch = '-', width = 42) { return this.text(ch.repeat(width)); }
  build() { return Buffer.concat(this.parts); }
}

// v3.91: وقت التيكيت = وقت الطلب/الإرسال للمطبخ، مش وقت الطباعة —
// عشان إعادة طباعة تيكيت ما تدّيش وقت غلط للمطبخ.
const ticketTime = (order) => {
  const s = String((order && (order.fired_at || order.created_at || order.paid_at)) || '').trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) return s.slice(0, 19);
  return new Date().toLocaleString('en-GB');
};
const ORDER_TYPE_AR = { dine_in: 'صالة', takeaway: 'تيك أواي', delivery: 'دليفري', retail: 'تيك أواي' };

// Customer receipt (80mm). order: loadOrder shape + settings + branch name.
const DEMO_SUFFIX = /\s*-\s*نسخة تجريبية\s*$/;
const clean = (s) => String(s || '').replace(DEMO_SUFFIX, '');

// Bordered grid table (Excel-like cells) for thermal paper. cols are in raw
// LTR order (first = leftmost on paper); cell text must already be in visual
// order. Long cells wrap onto continuation lines inside the grid.
function gridTable(b, cols, rows, double = false) {
  const totalW = cols.reduce((s, c) => s + c.w, 0) + cols.length + 1;
  const rule = '-'.repeat(totalW);
  if (double) b.raw(GS, 0x21, 0x01);
  b.line(rule);
  for (const row of rows) {
    const chunks = row.map((s, i) => {
      s = String(s == null ? '' : s);
      // wrap at word boundaries so long names never split mid-word; a single
      // word longer than the column still hard-slices (no other option)
      const out = []; let rest = s;
      while (rest.length > cols[i].w) {
        let cut = rest.lastIndexOf(' ', cols[i].w);
        if (cut <= 0) cut = cols[i].w;
        out.push(rest.slice(0, cut).trimEnd());
        rest = rest.slice(cut).trimStart();
      }
      out.push(rest);
      return out;
    });
    const n = Math.max(...chunks.map((c) => c.length));
    for (let k = 0; k < n; k++) {
      b.line('|' + cols.map((c, i) => {
        const s = chunks[i][k] || '';
        return c.align === 'r' ? s.padStart(c.w) : s.padEnd(c.w);
      }).join('|') + '|');
    }
    b.line(rule);
  }
  if (double) b.raw(GS, 0x21, 0x00);
}

// trimmed grid numbers like the reference paper: 950.00 -> 950, 338.40 -> 338.4
const trimNum = (n) => {
  const v = Number(n) || 0;
  const f = v.toFixed(2);
  return f.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
};

// Arabic floor names for the table's floor field
const FLOORS_AR = ['الأرضي', 'الأول', 'التاني', 'التالت', 'الرابع', 'الخامس', 'السادس'];
const floorNameAr = (n) => {
  if (n === null || n === undefined || n === '') return null;
  const i = Number(n);
  if (!Number.isInteger(i) || i < 0) return null;
  return FLOORS_AR[i] ? `الدور ${FLOORS_AR[i]}` : `الدور ${i}`;
};

export function receiptTicket(order, settings, branchName, labels, demoActive) {
  const b = new Builder();
  const money = (n) => `${(Number(n) || 0).toFixed(2)}`;
  const typeAr = ORDER_TYPE_AR[order.order_type] || '';
  b.init().codepageArabic().align(1);
  if (LOGO_RASTER) b.bitmap(LOGO_RASTER);
  b.bold(true).doubleSize(true)
    .text(clean(settings.store_name_ar) || 'Nour El Bahr')
    .doubleSize(false).bold(false).feed(1);
  // wide branch strip
  if (branchName) b.band(clean(branchName));
  b.feed(1);
  // the number the kitchen calls out: bare digits in an emulated box, type under it
  b.divider('=');
  b.size3(true).bold(true).latin(String(order.daily_seq || order.receipt_no)).size3(false).bold(false);
  b.divider('=');
  if (typeAr) b.band(typeAr);
  b.feed(1);
  // info rows: value left, label right (date and time on separate lines)
  b.col(String(order.shift_id || '-'), 'الوردية');
  if (order.table_name) b.col(order.table_name, 'الطاولة');
  const rcptFloor = order.floor_name || floorNameAr(order.table_floor);
  if (order.table_floor != null && rcptFloor) b.col(rcptFloor, 'الدور');
  if (order.captain_name) b.col(order.captain_name, 'الكابتن');
  const dt = String(order.paid_at || order.created_at || '');
  const sp = dt.indexOf(' ');
  b.col(sp > 0 ? dt.slice(0, sp) : dt || '-', 'التاريخ');
  if (sp > 0) b.col(dt.slice(sp + 1), 'الوقت');
  if (order.cashier_name) b.col(order.cashier_name, 'الكاشير');
  b.feed(1).divider('=').feed(1);
  // items grid (RTL): الصنف wide on the right, then الكمية, السعر, الإجمالي
  gridTable(b,
    [{ w: 8, align: 'l' }, { w: 7, align: 'l' }, { w: 6, align: 'l' }, { w: 16, align: 'r' }],
    [
      [toVisual('الإجمالي'), toVisual('السعر'), toVisual('العدد'), toVisual('الصنف')],
      ...order.items.flatMap((it) => {
        const nm = it.cook_method ? `${it.name} - ${(labels && labels[it.cook_method]) || modifierLabel(it.cook_method)}` : it.name;
        const rows = [[trimNum(it.total), trimNum(it.unit_price), trimNum(it.qty), toVisual(nm)]];
        if (it.note) rows.push(['', '', '', toVisual(it.note)]);
        return rows;
      }),
    ], false);
  b.feed(1);
  b.col(money(order.subtotal), 'إجمالي الأصناف');
  const disc = order.subtotal - (order.total - (order.delivery_fee || 0) - (order.service_amount || 0));
  if (disc > 0) b.col(`-${money(disc)}`, 'الخصم');
  if ((order.delivery_fee || 0) > 0) b.col(money(order.delivery_fee), 'دليفري');
  if ((order.service_amount || 0) > 0) b.col(money(order.service_amount), 'خدمة');
  if (order.vat_amount > 0) b.col(money(order.vat_amount), `الضريبة (${order.vat_rate || settings.vat_rate || 14}%)`);
  b.divider('=');
  b.raw(GS, 0x21, 0x01); // double height, single width: the black total band stays full-width
  b.band(`الإجمالي  ${money(order.total)} ج.م`);
  b.raw(GS, 0x21, 0x00);
  const pays = (order.payments || []).filter(x => !x.method.startsWith('refund_'));
  const paid = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  if (pays.length) {
    b.col(`${money(paid)} ج.م`, 'المدفوع');
    const change = paid - (Number(order.total) || 0);
    if (change > 0.004) b.col(`${money(change)} ج.م`, 'الباقي');
  }
  b.feed(1).align(1)
    .latin('Hot line')
    .bold(true).latin(settings.hotline || '17878').bold(false);
  b.band(clean(settings.receipt_footer_ar) || 'شكراً لزيارتكم نور البحر');
  b.feed(1).qr(`DEMO|demo|${order.receipt_no}|${money(order.total)}`);
  /* v3.73: اللافتة بتطبع بس لو البيانات مزروعة فعلاً — مش على كل تيكيت */
  if (demoActive) b.text('نسخة تجريبية - كل البيانات وهمية للعرض').latin('DEMO - NOT A TAX RECEIPT');
  b.feed(3).cut();
  return b.build();
}

// Kitchen/bar station ticket: big qty, item names, notes, urgent flag.

export function stationTicket(order, items, stationName, labels) {
  const b = new Builder();
  const typeAr = ORDER_TYPE_AR[order.order_type] || order.order_type || '';
  b.init().codepageArabic().align(1);
  // hall / order type on top, big (reference layout)
  if (typeAr) { b.raw(GS, 0x21, 0x01).bold(true).text(typeAr).bold(false).raw(GS, 0x21, 0x00); }
  // the number the kitchen calls out, in an emulated box
  b.divider('=');
  b.size3(true).bold(true).latin(String(order.daily_seq || order.receipt_no)).size3(false).bold(false);
  b.divider('=');
  if (order.urgent) b.band('!! مستعجل !!');
  b.feed(1).align(0);
  // info grid (RTL): label on the right, value on the left — كاشير، كابتن، الدور، طاولة، الوقت، الطابعة
  const infoRows = [[toVisual(order.cashier_name || '-'), toVisual('كاشير')]];
  infoRows.push([toVisual(order.captain_name || '-'), toVisual('كابتن')]);
  const fl = order.floor_name || floorNameAr(order.table_floor);
  if (fl) infoRows.push([toVisual(fl), toVisual('الدور')]);
  if (order.table_name) infoRows.push([toVisual(order.table_name), toVisual('طاولة')]);
  infoRows.push([ticketTime(order), toVisual('الوقت')]);
  infoRows.push([toVisual(stationName), toVisual('الطابعة')]);
  gridTable(b, [{ w: 27, align: 'r' }, { w: 12, align: 'r' }], infoRows, false);
  b.feed(1);
  // items grid (our style, kept): الصنف big on the right, plain العدد, ملاحظات — no prices
  gridTable(b,
    [{ w: 12, align: 'r' }, { w: 10, align: 'l' }, { w: 16, align: 'r' }],
    [
      [toVisual('ملاحظات'), toVisual('العدد'), toVisual('الصنف')],
      ...items.map((it) => [
        toVisual(it.note || ''),
        it.unit ? toVisual(`${trimNum(it.qty)} ${it.unit}`) : trimNum(it.qty),
        toVisual(it.cook_method ? `${it.name} - ${(labels && labels[it.cook_method]) || modifierLabel(it.cook_method)}` : it.name),
      ]),
    ], true);
  b.align(1).feed(1).latin(order.receipt_no).feed(2).cut();
  return b.build();
}

// v3.57: تيكيت الكابتن — يتطبع لحظة إرسال الطلب (قرار المالك: الطباعة في لحظتين، مش مرة واحدة).
// أصناف وكميات وملاحظات وترابيزة وكابتن، من غير أسعار — ده طلب مش فاتورة.
export function captainTicket(order, items, stationName, labels, demoActive) {
  const b = new Builder();
  const typeAr = ORDER_TYPE_AR[order.order_type] || order.order_type || '';
  b.init().codepageArabic().align(1);
  b.inverse(true).bold(true).frag(' تيكيت الكابتن ').inverse(false).bold(false).feed(1);
  if (typeAr) { b.raw(GS, 0x21, 0x01).text(typeAr).raw(GS, 0x21, 0x00); }
  b.divider('=');
  b.size3(true).bold(true).latin(String(order.daily_seq || order.receipt_no)).size3(false).bold(false);
  b.divider('=');
  b.feed(1).align(0);
  const infoRows = [[toVisual(order.captain_name || '-'), toVisual('كابتن')]];
  const fl = order.floor_name || floorNameAr(order.table_floor);
  if (fl) infoRows.push([toVisual(fl), toVisual('الدور')]);
  if (order.table_name) infoRows.push([toVisual(order.table_name), toVisual('طاولة')]);
  infoRows.push([ticketTime(order), toVisual('الوقت')]);
  infoRows.push([toVisual(stationName), toVisual('الطابعة')]);
  gridTable(b, [{ w: 27, align: 'r' }, { w: 12, align: 'r' }], infoRows, false);
  b.feed(1);
  gridTable(b,
    [{ w: 12, align: 'r' }, { w: 10, align: 'l' }, { w: 16, align: 'r' }],
    [
      [toVisual('ملاحظات'), toVisual('العدد'), toVisual('الصنف')],
      ...items.map((it) => [
        toVisual(it.note || ''),
        it.unit ? toVisual(`${trimNum(it.qty)} ${it.unit}`) : trimNum(it.qty),
        toVisual(it.cook_method ? `${it.name} - ${(labels && labels[it.cook_method]) || modifierLabel(it.cook_method)}` : it.name),
      ]),
    ], true);
  b.align(1).feed(1);
  b.text(`عدد الأصناف: ${items.length}`).feed(1);
  if (demoActive) b.text('نسخة تجريبية');
  b.latin(order.receipt_no).feed(2).cut();
  return b.build();
}

// Cancel ticket for the kitchen/bar stations when an order is voided: bold
// inverted-style "ملغي" header, receipt no, table, items (with X marks),
// optional reason and time. Thermal paper is single-color; the red lives on
// the kitchen screen card, the paper gets size + weight instead.
export function cancelTicket(order, reason, stationName) {
  const b = new Builder();
  const typeAr = ORDER_TYPE_AR[order.order_type] || order.order_type || '';
  b.init().codepageArabic().align(1);
  b.raw(GS, 0x21, 0x01).band('*** ملغي ***').raw(GS, 0x21, 0x00);
  b.bold(true).text(stationName).bold(false).feed(1);
  b.divider('=');
  b.size3(true).bold(true).latin(String(order.daily_seq || order.receipt_no)).size3(false).bold(false);
  b.divider('=');
  if (typeAr) b.inverse(true).bold(true).frag(` ${typeAr} `).inverse(false).bold(false);
  if (order.table_name) b.frag('  ').bold(true).frag(toVisual(order.table_name)).bold(false);
  if (typeAr || order.table_name) b.raw(LF);
  b.latin(order.receipt_no);
  b.divider('=').feed(1).align(0);
  gridTable(b,
    [{ w: 16, align: 'r' }, { w: 6, align: 'l' }, { w: 16, align: 'r' }],
    [
      [toVisual('ملاحظات'), toVisual('العدد'), toVisual('الصنف')],
      ...(order.items || []).map((it) => [toVisual(it.note || ''), `×${it.qty}`, toVisual(`× ${it.name}`)]),
    ], true);
  if (reason) { b.feed(1).align(1).bold(true).text(`السبب: ${reason}`).bold(false).align(0); }
  b.divider('-').align(1).feed(1).text(new Date().toLocaleString('en-GB')).feed(2).cut();
  return b.build();
}

// Test ticket proving the path end to end.
export function testTicket(stationName) {
  const b = new Builder();
  b.init().codepageArabic().align(1).bold(true)
    .text('نور البحر - تجربة طباعة')
    .bold(false)
    .latin(`station: ${stationName} - ${new Date().toISOString()}`)
    .text('لو وصلت الورقة دي، الطابعة شغالة (نسخة تجريبية)')
    .feed(3).cut();
  return b.build();
}

// 80mm has 42 columns; a long Arabic name would push the price off-grid, so
// it wraps: name on its own line, qty x price on the next (standard thermal layout).
function itemLine(b, total, name, qty) {
  const oneLine = `${name} x ${qty}`;
  if (oneLine.length <= 32) b.col(total, oneLine);
  else { b.text(String(name)); b.col(total, `   x ${qty}`); }
}

function payLabel(m) {
  return { cash: 'كاش', card: 'فيزا/ماستر', vodafone_cash: 'فودافون كاش', instapay: 'إنستا باي', loyalty_points: 'نقاط ولاء' }[m] || m;
}

// Refund slip (80mm): clearly titled مرتجع, negative amounts, refund method,
// optional reason. Printed from the return endpoint so the cash refund leaves
// a paper trail; same demo/ETA labels as the sale receipt.
export function refundTicket(order, refund, settings, branchName, demoActive) {
  const b = new Builder();
  const money = (n) => `${(Number(n) || 0).toFixed(2)}`;
  b.init().codepageArabic().align(1).bold(true).doubleSize(true)
    .text(demoActive ? 'إيصال مرتجع - نسخة تجريبية' : 'إيصال مرتجع')
    .doubleSize(false).bold(false)
    .latin(`${order.receipt_no} - ${new Date().toLocaleString('en-GB')}`)
    .text(branchName || '')
    .text(`الكاشير: ${order.cashier_name || '-'}`)
    .divider('=');
  b.align(0);
  for (const it of refund.items) {
    itemLine(b, `-${money(it.refund)}`, it.name, it.qty);
  }
  b.divider();
  b.bold(true).doubleSize(true).col(`-${money(refund.total)}`, 'إجمالي المرتجع', 21).doubleSize(false).bold(false);
  b.col(money(refund.total), `رد بـ ${payLabel(String(refund.method || 'cash').replace('refund_', ''))}`);
  if (refund.reason) b.text(`السبب: ${refund.reason}`);
  b.align(1).feed(1)
    .latin('NOT ETA-SUBMITTED - NOT A TAX RECEIPT')
    .text('إيصال غير ضريبي - غير مُرسل لمصلحة الضرائب');
  if (demoActive) b.bold(true).text('نسخة تجريبية - كل البيانات وهمية للعرض').bold(false);
  b.feed(3).cut();
  return b.build();
}

// Day-close (Z) report for the 80mm receipt printer: long, sectioned end-of-day report (Square/Toast/Odoo style).
const Z_TYPE_AR = { dine_in: 'صالة (طاولات)', takeaway: 'تيك أواي', delivery: 'دليفري', retail: 'بيع مباشر' };
const Z_PAY_AR = { cash: 'كاش', vodafone_cash: 'فودافون كاش', instapay: 'إنستا باي', deferred: 'آجل', card: 'كارت' };
export function zTicket(z, seq, branchName, storeName) {
  const b = new Builder();
  const money = (n) => `${(Number(n) || 0).toFixed(2)}`;
  const q = (n) => `${Math.round((Number(n) || 0) * 1000) / 1000}`;
  const neg = (n, extra) => { const v = Number(n) || 0; return v > 0 ? `-${money(v)}${extra ? ' (' + extra + ')' : ''}` : money(0) + (extra ? ' (' + extra + ')' : ''); };
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  const sec = (t) => { b.feed(1); b.bold(true).text(t).bold(false); };
  b.init().codepageArabic().align(1).bold(true).doubleSize(true).text(storeName || 'Nour El Bahr').doubleSize(false).bold(false);
  b.text('تقرير إغلاق يوم العمل (Z)'); // v3.44: يوم عمل مفتوح من آخر إغلاق، مش «النهاردة» بالساعة
  if (z.window_from) b.text(`من ${String(z.window_from).slice(0, 16).replace('T', ' ')} إلى ${String(z.window_to || '').slice(0, 16).replace('T', ' ')}`);
  if (branchName) b.band(String(branchName));
  b.latin(`Z #${seq}   ${z.date}`);
  b.align(0);
  b.col(z.window_to || '-', 'آخر عملية');
  b.col(z.window_from || '-', 'أول عملية');
  b.divider('=');
  sec('ملخص المبيعات');
  b.col(money(z.subtotal), 'إجمالي المبيعات قبل الخصم');
  b.col(neg(z.discount, z.disc_n || 0), 'الخصومات');
  if (z.delivery_fees) b.col(money(z.delivery_fees), 'رسوم التوصيل');
  if (z.service > 0) b.col(money(z.service), 'الخدمة');
  b.col(money(z.vat), 'الضريبة');
  b.bold(true).doubleSize(true).col(money(z.net_sales), 'إجمالي المدفوع', 21).doubleSize(false).bold(false);
  b.col(String(z.orders), 'عدد الطلبات');
  b.col(money(z.avg_basket), 'متوسط الفاتورة');
  b.divider();
  sec('توزيع المدفوعات');
  for (const [k, v] of Object.entries(z.by_method || {})) if (!k.startsWith('refund_')) b.col(money(v), Z_PAY_AR[k] || k);
  b.bold(true).col(money(z.pay_total ?? z.net_sales), 'إجمالي المبيعات المحصّلة').bold(false);
  if (z.refunds) b.text(`(مرتجعات -${money(z.refunds)} خارج الإجمالي، مخصومة من الخزنة)`);
  if (z.settled && z.settled.n) b.col(money(z.settled.total), `تحصيل آجل (${z.settled.n})`);
  b.divider();
  sec('أنواع الطلبات');
  for (const [k, v] of Object.entries(z.by_order_type || {})) if (v.count) b.col(`${v.count} طلب | ${money(v.total)}`, Z_TYPE_AR[k] || k);
  b.col(String(z.tables_count || 0), 'طاولات اتخدمت');
  b.divider();
  if ((z.categories || []).length) {
    sec('المبيعات حسب الفئة');
    for (const c of z.categories) b.col(`${q(c.qty)} / ${money(c.value)}`, c.name);
    b.divider();
  }
  sec('مبيعات الأصناف (الكمية / القيمة)');
  if (!(z.items || []).length) b.text('لا توجد مبيعات');
  for (const i of z.items || []) b.col(`${q(i.qty)} / ${money(i.value)}`, i.name);
  b.divider();
  sec('الإلغاءات والمرتجعات');
  b.col(`${z.voids} | ${money(z.void_total)} | ${z.void_pct || 0}%`, 'طلبات ملغية');
  b.col(`${z.returns_n || 0} | ${money(z.returns_total || 0)}`, 'مرتجعات');
  for (const r of z.returns || []) b.col(`${r.n} | ${money(r.amount)}`, r.reason);
  b.divider();
  sec('الخزنة');
  b.col(money(z.cash?.opening), 'رصيد افتتاحي');
  b.col(money(z.cash?.cash_in), 'نقدي من المبيعات (بعد المرتجع)');
  if (z.cash?.settled_cash) b.col(money(z.cash.settled_cash), 'نقدي من الآجل');
  if (z.cash?.collect) b.col(`-${money(z.cash.collect)}`, 'توريد للخزنة');
  if (z.cash?.payout) b.col(`-${money(z.cash.payout)}`, 'مسحوبات');
  b.col(neg(z.expenses, z.expenses_n || 0), 'مصروفات');
  b.col(money(z.cash?.expected), 'المتوقع');
  b.col(money(z.cash?.counted), 'المعدود');
  b.bold(true).col(money(z.cash_variance), 'الفرق (زيادة/عجز)').bold(false);
  b.divider();
  sec('الورديات');
  for (const sh of z.shifts || []) {
    b.text(`${sh.cashier_name || '-'}${sh.status === 'open' ? ' (مفتوحة)' : ''}`);
    b.col(`${money(sh.closing_cash)} / ${money(sh.expected_cash)}`, 'معدود / متوقع');
  }
  b.divider();
  if ((z.hours || []).length) {
    sec('ساعات الذروة');
    for (const h of z.hours) b.col(`${h.orders} | ${money(h.total)}`, hh(h.hour));
    b.divider();
  }
  b.feed(1).text('توقيع الكاشير: ______________').text('توقيع المدير: ______________').feed(1)
    .latin('INTERNAL Z REPORT - NOT A TAX INVOICE').text('تقرير داخلي - مش فاتورة ضريبية').feed(3).cut();
  return b.build();
}
