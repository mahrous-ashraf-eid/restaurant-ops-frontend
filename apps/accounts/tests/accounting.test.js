'use strict';
// Accounting engine tests — run with: node --test tests/accounting.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const acc = require('../server.js');

function fresh() {
  const db = acc.openDb(':memory:');
  return db;
}

test('the chart of accounts seeds with unique codes and no orphan parents', () => {
  const db = fresh();
  const rows = db.prepare('SELECT code,parent FROM accounts').all();
  const codes = new Set(rows.map((r) => r.code));
  assert.equal(codes.size, rows.length, 'codes must be unique');
  for (const r of rows) if (r.parent) assert.ok(codes.has(r.parent), 'missing parent ' + r.parent);
});

test('a journal entry must balance to the piaster', () => {
  const db = fresh();
  assert.throws(() => acc.postEntry(db, {
    day: '2026-11-01', memo: 'test', lines: [
      { account: '1101', debit: 100 },
      { account: '4101', credit: 90 },
    ],
  }), /مش متوازن/);
});

test('a group account cannot be posted to', () => {
  const db = fresh();
  assert.throws(() => acc.postEntry(db, {
    day: '2026-11-01', memo: 'test', lines: [
      { account: '11', debit: 100 },
      { account: '4101', credit: 100 },
    ],
  }), /تجميعي/);
});

test('a sale posts cash, revenue and VAT and the entry balances', () => {
  const db = fresh();
  const out = acc.postSale(db, {
    event_id: 'cashier-b1-0001', branch: 'b1', ts: '2026-11-02T18:00:00.000Z',
    total: 1140, discount: 0, order_type: 'dine_in', status: 'paid',
    payments: [{ method: 'cash', amount: 640 }, { method: 'card', amount: 500 }],
  });
  assert.equal(out.ok, true);
  const tb = acc.trialBalance(db, { from: '2026-11-02', to: '2026-11-02' });
  assert.ok(tb.balanced, 'trial balance must balance');
  const vat = acc.vatReport(db, { from: '2026-11-02', to: '2026-11-02' });
  assert.equal(vat.output_vat, 140, 'VAT backed out of a 1140 VAT-inclusive sale at 14% is 140');
  assert.equal(vat.net_due, 140);
  const cash = tb.rows.find((r) => r.code === '1101');
  assert.equal(cash.debit, 640);
});

test('a discounted sale stays balanced and records the discount gross', () => {
  const db = fresh();
  acc.postSale(db, {
    event_id: 'cashier-b1-0002', branch: 'b1', ts: '2026-11-02T19:00:00.000Z',
    total: 950, discount: 50, order_type: 'takeaway', status: 'paid',
    payments: [{ method: 'cash', amount: 950 }],
  });
  const tb = acc.trialBalance(db, { from: '2026-11-02', to: '2026-11-02' });
  assert.ok(tb.balanced);
  const disc = tb.rows.find((r) => r.code === '4401');
  assert.equal(disc.debit, 50);
  const rev = tb.rows.find((r) => r.code === '4103');
  // 950 cash + 50 discount = 1000 gross, VAT backed out of the net paid amount
  assert.equal(acc.r2(rev.credit), 1000 - acc.r2(950 - 950 * 100 / 114));
});

test('the same event_id is never posted twice', () => {
  const db = fresh();
  const ev = {
    event_id: 'cashier-b1-0003', branch: 'b1', ts: '2026-11-03T12:00:00.000Z',
    total: 114, status: 'paid', payments: [{ method: 'cash', amount: 114 }],
  };
  const a = acc.postSale(db, ev);
  const b = acc.postSale(db, ev);
  assert.equal(a.ok, true);
  assert.equal(b.duplicate, true);
  const count = db.prepare("SELECT COUNT(*) c FROM journals WHERE event_id='cashier-b1-0003'").get().c;
  assert.equal(count, 1);
});

test('a refund reverses the sale', () => {
  const db = fresh();
  acc.postSale(db, {
    event_id: 'cashier-b1-0004', branch: 'b1', ts: '2026-11-04T12:00:00.000Z',
    total: 570, status: 'paid', payments: [{ method: 'cash', amount: 570 }],
  });
  acc.postSale(db, {
    event_id: 'cashier-b1-0004-r', branch: 'b1', ts: '2026-11-04T13:00:00.000Z',
    total: 570, status: 'refunded', payments: [{ method: 'cash', amount: 570 }],
  });
  const tb = acc.trialBalance(db, { from: '2026-11-04', to: '2026-11-04' });
  assert.ok(tb.balanced);
  assert.equal(tb.rows.length, 0, 'a full refund leaves no balance behind');
});

test('waste moves value from inventory to the waste expense', () => {
  const db = fresh();
  acc.postSale(db, {
    event_id: 'cashier-b1-0005', branch: 'b1', ts: '2026-11-05T12:00:00.000Z',
    total: 300, status: 'waste',
  });
  const tb = acc.trialBalance(db, { from: '2026-11-05', to: '2026-11-05' });
  assert.equal(tb.rows.find((r) => r.code === '5201').debit, 300);
  assert.equal(tb.rows.find((r) => r.code === '1201').credit, 300);
});

test('a purchase on vendor credit lands in accounts payable with the vendor name', () => {
  const db = fresh();
  acc.postPurchase(db, {
    event_id: 'wh-b1-0001', branch: 'b1', date: '2026-11-06', vendor: 'مزرعة الدلتا',
    total: 1140, paid_from: 'vendor', inventory_account: '1201',
  });
  const aging = acc.apAging(db, { asOf: '2026-11-30' });
  assert.equal(aging.length, 1);
  assert.equal(aging[0].vendor, 'مزرعة الدلتا');
  assert.equal(aging[0].balance, 1140);
  assert.equal(acc.trialBalance(db).balanced, true);
});

test('payroll posts net payable, employee insurance, payroll tax and employer insurance', () => {
  const db = fresh();
  acc.postPayroll(db, {
    event_id: 'hr-2026-10-b1', branch: 'b1', month: '2026-10',
    gross: 10000, employee_si: 1100, employer_si: 1875, payroll_tax: 400,
  });
  const tb = acc.trialBalance(db);
  assert.ok(tb.balanced);
  assert.equal(tb.rows.find((r) => r.code === '2501').credit, 8500);
  assert.equal(tb.rows.find((r) => r.code === '2301').credit, 2975);
  assert.equal(tb.rows.find((r) => r.code === '2401').credit, 400);
});

test('a day close with a cash shortage posts a cash difference, and zero variance posts nothing', () => {
  const db = fresh();
  const none = acc.postDayClose(db, { event_id: 'dc-b1-2026-11-07', branch: 'b1', date: '2026-11-07', cash_variance: 0 });
  assert.equal(none.posted, false);
  acc.postDayClose(db, { event_id: 'dc-b1-2026-11-08', branch: 'b1', date: '2026-11-08', cash_variance: -45.5 });
  const tb = acc.trialBalance(db, { from: '2026-11-08', to: '2026-11-08' });
  assert.equal(tb.rows.find((r) => r.code === '5701').debit, 45.5);
  assert.ok(tb.balanced);
});

test('a closed month rejects new entries until it is reopened', () => {
  const db = fresh();
  acc.setSetting(db, 'company_name', 'نور البحر');
  db.prepare("INSERT INTO periods(ym,status) VALUES('2026-10','closed')").run();
  assert.throws(() => acc.postEntry(db, {
    day: '2026-10-15', memo: 'late', lines: [{ account: '1101', debit: 10 }, { account: '4101', credit: 10 }],
  }), /مقفول/);
  const ok = acc.postEntry(db, {
    day: '2026-11-15', memo: 'november', lines: [{ account: '1101', debit: 10 }, { account: '4101', credit: 10 }],
  });
  assert.equal(ok.ok, true);
});

test('the income statement reports prime cost and margins from real entries', () => {
  const db = fresh();
  acc.postSale(db, { event_id: 'sale-b1-0001', branch: 'b1', ts: '2026-11-09T12:00:00.000Z', total: 11400, status: 'paid', payments: [{ method: 'cash', amount: 11400 }] });
  acc.postEntry(db, { day: '2026-11-09', memo: 'food cost', lines: [{ account: '5101', debit: 3000 }, { account: '1201', credit: 3000 }] });
  acc.postPayroll(db, { event_id: 'payroll-2026-11-b1', branch: 'b1', month: '2026-11', gross: 2000, employee_si: 0, employer_si: 0, payroll_tax: 0 });
  const is = acc.incomeStatement(db, { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(is.net_revenue, 10000);
  assert.equal(is.cogs, 3000);
  assert.equal(is.prime_cost, 5000);
  assert.equal(is.ratios.food_cost_pct, 30);
  assert.equal(is.ratios.labor_pct, 20);
  assert.equal(is.ratios.prime_cost_pct, 50);
});

test('the balance sheet stays in balance after mixed activity', () => {
  const db = fresh();
  acc.postEntry(db, { day: '2026-11-01', memo: 'capital', lines: [{ account: '1110', debit: 50000 }, { account: '3101', credit: 50000 }] });
  acc.postSale(db, { event_id: 'sale-b1-0002', branch: 'b1', ts: '2026-11-02T12:00:00.000Z', total: 2280, status: 'paid', payments: [{ method: 'cash', amount: 2280 }] });
  acc.postPurchase(db, { event_id: 'purchase-b1-0002', branch: 'b1', date: '2026-11-03', vendor: 'مورد', total: 1140, paid_from: 'cash' });
  acc.postExpense(db, { date: '2026-11-04', amount: 500, bucket: 'rent', paid_from: 'bank' });
  const bs = acc.balanceSheet(db, { asOf: '2026-11-30' });
  const tb = acc.trialBalance(db);
  assert.ok(tb.balanced);
  assert.equal(acc.r2(bs.total_assets - bs.total_liabilities - bs.total_equity - bs.unclosed_profit), 0);
});

test('VAT excluded mode adds tax on top instead of backing it out', () => {
  const db = fresh();
  acc.setSetting(db, 'vat_included', '0');
  const v = acc.splitVat(db, 1000);
  assert.equal(v.net, 1000);
  assert.equal(v.vat, 140);
});

test('negative and non-numeric money values are rejected', () => {
  const db = fresh();
  assert.throws(() => acc.postSale(db, { event_id: 'bad-sale-0001', ts: '2026-11-01', total: -5, status: 'paid' }), /total/);
  assert.throws(() => acc.postSale(db, { event_id: 'bad-sale-0002', ts: '2026-11-01', total: 'abc', status: 'paid' }), /total/);
});

test('cashier-shaped sale: wallet, deferred (on account) and extra fields post and balance', () => {
  const db = fresh();
  acc.postSale(db, {
    event_id: 'cashier-b1-0002aa', source: 'cashier', branch: 'b1', order_id: 'R-2', ts: '2026-11-03T18:00:00.000Z',
    items: [{ sku: '1', name: 'سمك', qty: 2, unit_price: 100 }], discount: 0, total: 300, payment: 'cash',
    payments: [{ method: 'vodafone_cash', amount: 100 }, { method: 'deferred', amount: 200 }],
    status: 'paid', order_type: 'takeaway', order_type_raw: 'retail', demo: true,
  });
  const tb = acc.trialBalance(db, { from: '2026-11-03', to: '2026-11-03' });
  assert.ok(tb.balanced);
  assert.equal(tb.rows.find((r) => r.code === '1120').debit, 100);
  assert.equal(tb.rows.find((r) => r.code === '1301').debit, 200);
  assert.equal(tb.rows.find((r) => r.code === '1101'), undefined, 'nothing should fall back to the cash box');
});

test('warehouse receipt on account with vat:false books inventory vs payable, no input VAT', () => {
  const db = fresh();
  acc.postPurchase(db, {
    event_id: 'wh-in-000123', source: 'warehouse', branch: 'central', date: '2026-11-04',
    vendor: 'مزرعة الدلتا', doc_no: 'PO-7', total: 500, paid_from: 'vendor', inventory_account: '1201', vat: false,
  });
  const tb = acc.trialBalance(db, { from: '2026-11-04', to: '2026-11-04' });
  assert.ok(tb.balanced);
  assert.equal(tb.rows.find((r) => r.code === '1201').debit, 500);
  assert.equal(tb.rows.find((r) => r.code === '2101').credit, 500);
  assert.equal(tb.rows.find((r) => r.code === '1303'), undefined);
});

test('payroll recovers advances against the employee advances asset and balances', () => {
  const db = fresh();
  acc.postPayroll(db, { event_id: 'hr-2026-11-b1', branch: 'b1', month: '2026-11', gross: 10000, employee_si: 1100, payroll_tax: 200, advances: 500 });
  const tb = acc.trialBalance(db, { from: '2026-11-01', to: '2026-11-30' });
  assert.ok(tb.balanced);
  assert.equal(tb.rows.find((r) => r.code === '1302').credit, 500);
  assert.equal(tb.rows.find((r) => r.code === '2501').credit, 8200);
});

test('delivery platform payout clears the receivable, books commission and bank, balances', () => {
  const db = fresh();
  acc.postSale(db, { event_id: 'cashier-b1-0009aa', branch: 'b1', ts: '2026-11-05T18:00:00.000Z', total: 1000, order_type: 'delivery', status: 'paid', payments: [{ method: 'deferred', amount: 1000 }] });
  acc.postSettlement(db, { event_id: 'settle-talabat-2026-11-w1', branch: 'b1', date: '2026-11-12', platform: 'Talabat', gross: 1000, commission: 200, commission_vat: 28 });
  const tb = acc.trialBalance(db, { from: '2026-11-01', to: '2026-11-30' });
  assert.ok(tb.balanced);
  const r = (c) => tb.rows.find((x) => x.code === c);
  const open = r('1301'); assert.ok(!open || (open.debit || 0) === (open.credit || 0), 'platform receivable is cleared');
  assert.equal(r('1110').debit, 772); assert.equal(r('5408').debit, 200); assert.equal(r('1303').debit, 28);
  assert.throws(() => acc.postSettlement(db, { event_id: 'settle-bad-0001', date: '2026-11-12', gross: 100, commission: 150 }), /العمولة/);
});

test('owner feed: summary balances and movements come from the ledger', () => {
  const db = fresh();
  acc.postSale(db, { event_id: 'cashier-b1-0011aa', branch: 'b1', ts: '2026-11-06T18:00:00.000Z', total: 500, order_type: 'dine_in', status: 'paid', payments: [{ method: 'cash', amount: 300 }, { method: 'instapay', amount: 200 }] });
  acc.postPayroll(db, { event_id: 'hr-2026-11-b1', branch: 'b1', month: '2026-11', gross: 1000, advances: 100 });
  const s = acc.feedSummary(db, '2026-11-06');
  assert.equal(typeof s.treasury, 'number');
  assert.equal(s.treasury, 300); assert.equal(s.bank, 200);
  assert.equal(s.today_in, 500); assert.equal(s.advances_open, -100, 'recovered with no advance booked first shows as a negative balance');
  assert.equal(s.payables_open, 900);
  const m = acc.feedMovements(db, '2026-11-01', '2026-11-30');
  assert.equal(m.rows.length, 2);
  assert.ok(m.rows.every((r) => r.kind === 'in' && ['treasury', 'bank'].includes(r.account)));
});

test('demo seed is idempotent: running it twice does not double any totals', () => {
  const { execFileSync } = require('node:child_process');
  const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
  const dbf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'seed-')), 'a.db');
  const run = () => execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'scripts', 'seed-demo.js')], { env: { ...process.env, ACC_DB: dbf }, encoding: 'utf8' });
  const sum = () => { const d = acc.openDb(dbf); const n = d.prepare('SELECT COUNT(*) c, ROUND(SUM(debit),2) t FROM lines').get(); d.close && d.close(); return n; };
  run(); const a = sum(); run(); const b = sum();
  assert.deepEqual(b, a);
});

// ---- inter-branch transfer at the sender's price ----
const TR = (id, cost, price, extra = {}) => ({ event_id: id, from_branch: 'b1', to_branch: 'b3', date: '2026-11-29', ref: 'TR-1', lines: [{ inventory_account: '1201', cost, price }], ...extra });
const bal = (db, a, br) => db.prepare('SELECT ROUND(COALESCE(SUM(debit)-SUM(credit),0),2) b FROM lines WHERE account=?' + (br === undefined ? '' : br === null ? ' AND branch IS NULL' : ' AND branch=?')).get(...[a].concat(br ? [br] : [])).b;
test('transfer at a custom price: both branches posted, journal balances, group profit unchanged', () => {
  const db = fresh(); const r = acc.postTransfer(db, TR('t-0001', 500, 1000));
  assert.ok(r);
  const all = db.prepare('SELECT ROUND(SUM(debit)-SUM(credit),2) d FROM lines').get().d; assert.equal(all, 0);
  assert.equal(bal(db, '1304'), 1000); assert.equal(bal(db, '2601'), -1000);
  assert.equal(bal(db, '1201', 'b1'), -500); assert.equal(bal(db, '1201', 'b3'), 1000);
  assert.equal(bal(db, '4801'), 0, 'margin 500 at sender is cancelled by the group elimination');
  assert.equal(bal(db, '1209'), -500);
  const inc = acc.incomeStatement(db, {}); assert.equal(acc.r2(inc.net_profit || 0), 0);
});
test('transfer: retry with same event_id posts nothing new; below-cost price is rejected', () => {
  const db = fresh(); acc.postTransfer(db, TR('t-0002', 500, 600)); const n = db.prepare('SELECT COUNT(*) c FROM journals').get().c;
  acc.postTransfer(db, TR('t-0002', 500, 600)); assert.equal(db.prepare('SELECT COUNT(*) c FROM journals').get().c, n);
  assert.ok(acc.postTransfer(db, TR('t-0003', 500, 499)), 'a price below cost is now allowed (negative margin)');
  assert.throws(() => acc.postTransfer(db, TR('t-0004', 500, 0)));
  assert.throws(() => acc.postTransfer(db, TR('t-0005', 500, 600, { to_branch: 'b1' })));
  assert.throws(() => acc.postTransfer(db, TR('t-0006', 500, 600, { lines: [{ inventory_account: '5101', cost: 5, price: 6 }] })));
});
test('transfer at average price (no margin) leaves no margin; release moves the elimination into profit', () => {
  const db = fresh(); acc.postTransfer(db, TR('t-0007', 500, 500)); assert.equal(bal(db, '4801'), 0); assert.equal(bal(db, '1209'), 0);
  const d2 = fresh(); acc.postTransfer(d2, TR('t-0008', 500, 800));
  acc.postTransferRelease(d2, { event_id: 'r-0001', date: '2026-11-30', amount: 150, ref: 'x' }); assert.equal(bal(d2, '4801'), -150); assert.equal(bal(d2, '1209'), -150);
  acc.postTransferRelease(d2, { event_id: 'r-0001', date: '2026-11-30', amount: 150, ref: 'x' }); assert.equal(bal(d2, '4801'), -150, 'idempotent');
  acc.postTransferRelease(d2, { event_id: 'r-0002', date: '2026-11-30', amount: -50, ref: 'x' }); assert.equal(bal(d2, '4801'), -100);
  assert.throws(() => acc.postTransferRelease(d2, { event_id: 'r-0003', date: '2026-11-30', amount: 0 }));
  assert.throws(() => acc.postTransferRelease(d2, { event_id: 'r-0004', date: '2026-11-30', amount: 'abc' }));
});

// ---- loan days charged to the host branch ----
test('loan charge: host pays, home is credited, group payroll cost unchanged, idempotent, validated', () => {
  const db = fresh(); const ev = { event_id: 'hrloan-2026-11-b1-b3', month: '2026-11', from_branch: 'b1', to_branch: 'b3', amount: 1000, ref: '2 يوم' };
  acc.postPayroll(db, { event_id: 'hr-2026-11-b1', month: '2026-11', branch: 'b1', gross: 6000 });
  acc.postLoanCharge(db, ev); acc.postLoanCharge(db, ev);
  assert.equal(bal(db, '5301', 'b3'), 1000); assert.equal(bal(db, '5301', 'b1'), 5000); assert.equal(bal(db, '5301'), 6000, 'total payroll cost unchanged');
  assert.equal(bal(db, '1304', 'b1'), 1000); assert.equal(bal(db, '2601', 'b3'), -1000);
  assert.equal(db.prepare('SELECT ROUND(SUM(debit)-SUM(credit),2) d FROM lines').get().d, 0);
  assert.throws(() => acc.postLoanCharge(db, { ...ev, event_id: 'x-bad-1', amount: 0 }));
  assert.throws(() => acc.postLoanCharge(db, { ...ev, event_id: 'x-bad-2', to_branch: 'b1' }));
  assert.throws(() => acc.postLoanCharge(db, { ...ev, event_id: 'x-bad-3', month: '2026/11' }));
});

test('below-cost transfer: sender books a loss, group eliminates it, profit unchanged; release reverses sign', () => {
  const db = fresh(); acc.postTransfer(db, TR('t-0010', 500, 300));
  assert.equal(db.prepare('SELECT ROUND(SUM(debit)-SUM(credit),2) d FROM lines').get().d, 0);
  assert.equal(bal(db, '4801', 'b1'), 200); assert.equal(bal(db, '4801'), 0); assert.equal(bal(db, '1209'), 200);
  assert.equal(bal(db, '1201', 'b3'), 300); assert.equal(bal(db, '1201', 'b1'), -500);
  acc.postTransferRelease(db, { event_id: 'r-0010', date: '2026-11-30', amount: -200, ref: 'x' }); assert.equal(bal(db, '4801'), 200); assert.equal(bal(db, '1209'), 0);
  assert.throws(() => acc.postTransfer(db, TR('t-0011', 500, 0)));
});
