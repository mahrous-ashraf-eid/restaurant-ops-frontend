// Supplier credit: terms, PO due date, cash/credit at receipt -> accounting payables. Warehouse :4696, ledger :4697, local demo data only.
const B = 'http://127.0.0.1:4696', L = 'http://127.0.0.1:4697'
// clear SKIP (exit code 3) when the ledger app is not running: this test needs it on :4697 and it is not in this zip.
try { await fetch(L + '/api/version', { signal: AbortSignal.timeout(1500) }); }
catch { console.log('SKIP supplier-credit — محتاج تطبيق الحسابات شغال على ' + L + ' ومش موجود على الجهاز ده'); process.exit(3); };
let bad = 0; const t = (n, ok, x) => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : JSON.stringify(x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(base, m, p, b, ck, h = {}) { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'warehouse-app', ...(ck ? { cookie: ck } : {}), ...h }, body: b ? JSON.stringify(b) : undefined }); const c = (r.headers.get('set-cookie') || '').split(';')[0]; return { s: r.status, j: await r.json().catch(() => ({})), ck: c }; }
(async () => {
  const lg = await call(B, 'POST', '/api/login', { username: 'owner', password: 'Owner-pass-12345' }); const O = lg.ck; t('owner login', !!O);
  const al = await call(L, 'POST', '/api/login', { username: 'owner', password: 'demo1234' }, null, { 'x-requested-with': 'ledger' }); const AK = al.ck; t('ledger login', !!AK, al);
  const lj = (p) => call(L, 'GET', p, null, AK, { 'x-requested-with': 'ledger' });
  const it = (await call(B, 'POST', '/api/items', { name: 'صنف آجل', unit: 'كجم', category: 'جاف', min_qty: 1 }, O)); const items = (await call(B, 'GET', '/api/items', null, O)).j; const item = items.find(x => x.name === 'صنف آجل');
  t('item created', !!item, it);
  let r = await call(B, 'POST', '/api/suppliers', { name: 'مورد آجل تجريبي', phone: '0100000099', terms_days: 10 }, O); t('supplier with terms', r.s === 200 && r.j.id, r);
  const sid = r.j.id;
  r = await call(B, 'POST', '/api/suppliers', { name: 'مورد سيء', terms_days: 400 }, O); t('terms over 365 refused', r.s === 400, r);
  r = await call(B, 'POST', '/api/suppliers', { name: 'مورد سيء', terms_days: -1 }, O); t('negative terms refused', r.s === 400, r);
  r = await call(B, 'POST', '/api/suppliers', { name: 'مورد سيء', terms_days: 1.5 }, O); t('fractional terms refused', r.s === 400, r);
  t('supplier list returns terms', (await call(B, 'GET', '/api/suppliers', null, O)).j.find(s => s.id === sid).terms_days === 10);
  r = await call(B, 'POST', '/api/po', { supplier_id: sid, due_date: 'xx', lines: [{ item_id: item.id, qty: 10, price: 20 }] }, O); t('bad PO due date refused', r.s === 400, r);
  r = await call(B, 'POST', '/api/po', { supplier_id: sid, due_date: '2027-01-20', lines: [{ item_id: item.id, qty: 10, price: 20 }] }, O); t('PO with due date', r.s === 200, r); const po = r.j.id;
  t('PO list shows due date', (await call(B, 'GET', '/api/po', null, O)).j.find(p => p.id === po).due_date === '2027-01-20');
  r = await call(B, 'POST', '/api/receive', { idem: 'sc-recv-0001', item_id: item.id, qty: 5, unit_cost: 20, po_id: po }, O); t('credit receipt on PO (default)', r.s === 200, r);
  r = await call(B, 'POST', '/api/receive', { idem: 'sc-recv-0002', item_id: item.id, qty: 2, unit_cost: 20, supplier_id: sid, pay: 'cash' }, O); t('cash receipt', r.s === 200, r);
  r = await call(B, 'POST', '/api/receive', { idem: 'sc-recv-0003', item_id: item.id, qty: 2, unit_cost: 20, supplier_id: sid, pay: 'bitcoin' }, O); t('unknown pay method refused', r.s === 400, r);
  r = await call(B, 'POST', '/api/receive', { idem: 'sc-recv-0004', item_id: item.id, qty: 3, unit_cost: 20, supplier_id: sid, pay: 'credit' }, O); t('credit receipt without PO', r.s === 200, r);
  await sleep(2500);
  const st = (await lj('/api/vendor-statement?vendor=' + encodeURIComponent('مورد آجل تجريبي'))).j;
  t('payables hold only the credit receipts (100 + 60), not the cash one', st.balance === 160, st);
  t('terms came from the warehouse supplier', st.terms_days === 10, st);
  const dues = (st.open_invoices || []).map(i => i.due_date);
  t('PO invoice uses the PO due date, other uses day + 10', dues[0] === '2027-01-20' && dues[1] && dues[1] !== '2027-01-20', dues);
  const pay = await call(L, 'POST', '/api/vendor-payment', { event_id: 'sc-pay-0001', vendor: 'مورد آجل تجريبي', amount: 60, paid_from: 'cash' }, AK, { 'x-requested-with': 'ledger' }); t('vendor payment in ledger', pay.s === 200 && pay.j.balance_after === 100, pay);
  const cash = (await lj('/api/journal?limit=50')).j; t('cash purchase posted to cash box', JSON.stringify(cash).includes('1101'), 0);
  console.log(bad ? 'FAILED ' + bad : 'ALL PASS'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
