// Demo seed for delivery + customers (spec: ~5 riders, zones per branch,
// ~15 delivery orders across statuses, ~20 demo customers). All fictional.
export function seedDeliveryIfNeeded(db, getSetting, setSetting) {
  if (getSetting('mig_delivery_v1')) return;
  const demoFrom = db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM orders').get().m;
  const branches = db.prepare('SELECT code FROM branches WHERE visible = 1 ORDER BY code').all().map(r => r.code);
  const main = branches.includes('b1') ? 'b1' : (branches[0] || 'b1');
  const second = branches.find(b => b !== main);

  const riders = [
    [main, 'محمد الطيار', '01011112222'], [main, 'كريم عبد العال', '01122223333'],
    [main, 'مصطفى سريع', '01233334444'], [main, 'حسن الواد', '01544445555'],
    [main, 'علي بابا', '01055556666'],
  ];
  if (second) riders.push([second, 'سامي الجبل', '01066667777'], [second, 'طارق النور', '01177778888']);
  const insD = db.prepare('INSERT INTO drivers (branch, name, phone) VALUES (?,?,?)');
  for (const r of riders) insD.run(...r);

  const insZ = db.prepare('INSERT INTO zones (branch, name, fee, min_order, free_over, eta_minutes) VALUES (?,?,?,?,?,?)');
  insZ.run(main, 'وسط البلد', 15, 50, 0, 30);
  insZ.run(main, 'المنشية', 20, 80, 0, 40);
  insZ.run(main, 'أول فرع ١', 25, 100, 400, 45);
  insZ.run(main, 'ثان فرع ١', 30, 120, 0, 50);
  if (second) insZ.run(second, 'وسط البلد', 15, 50, 0, 35);

  const names = [
    ['أحمد عبد الله', '01001234567'], ['محمود سالم', '01112345678'], ['سارة إبراهيم', '01223456789'],
    ['منى حسن', '01534567890'], ['خالد عوض', '01045678901'], ['هالة فتحي', '01156789012'],
    ['عمر الشناوي', '01267890123'], ['نور الدين علي', '01578901234'], ['ياسمين كمال', '01089012345'],
    ['طارق سليم', '01190123456'], ['دينا رمزي', '01201234567'], ['وليد عصمت', '01512345098'],
    ['رانيا فؤاد', '01023450987'], ['شريف بدوي', '01134509876'], ['دعاء حجازي', '01245609875'],
    ['باسم يوسف', '01556709874'], ['إيمان شعبان', '01067809873'], ['هشام زكي', '01178909872'],
    ['لمى عادل', '01289009871'], ['كريم فخري', '01590109870'],
  ];
  const areas = ['وسط البلد', 'المنشية', 'أول فرع ١', 'ثان فرع ١'];
  const streets = ['الجيش', 'سعيد', 'الجمهورية', 'البحر', 'الحرفيين', 'النحاس', 'فرع ١-المحلة', 'الاستاد'];
  const insC = db.prepare('INSERT INTO customers (name, phone, phone_norm, phone_type, notes, blocked, blocked_reason) VALUES (?,?,?,?,?,?,?)');
  const insA = db.prepare('INSERT INTO customer_addresses (customer_id, label, area, street, building, floor, flat, landmark, is_default, last_used_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const custIds = [];
  names.forEach(([nm, ph], i) => {
    const blocked = i === 7 ? 1 : 0;
    const r = insC.run(nm, ph, ph, 'mobile', i % 4 === 0 ? 'يفضل عدم الاتصال بعد 10م' : null, blocked, blocked ? 'رفض استلام مرتين متتاليتين' : null);
    const cid = r.lastInsertRowid;
    custIds.push({ id: cid, name: nm, phone: ph });
    const area = areas[i % areas.length];
    insA.run(cid, 'البيت', area, streets[i % streets.length], String(3 + i), String((i % 5) + 1), String((i % 12) + 1),
      i % 3 === 0 ? 'بجوار صيدلية العزبي' : null, 1, new Date(Date.now() - (i + 1) * 86400000).toLocaleString('sv-SE'));
    if (i % 5 === 0) {
      insA.run(cid, 'الشغل', areas[(i + 1) % areas.length], streets[(i + 3) % streets.length], String(10 + i), '2', '4', 'فوق بنك مصر', 0,
        new Date(Date.now() - (i + 2) * 172800000).toLocaleString('sv-SE'));
    }
  });

  // ~15 delivery orders across the whole lifecycle
  const prods = db.prepare("SELECT id, name_ar, price, unit FROM products WHERE branch = ? AND is_active = 1 AND price > 0 LIMIT 4").all(main);
  if (prods.length === 0) { setSetting('mig_delivery_v1', '1'); return; }
  const driverIds = db.prepare('SELECT id FROM drivers WHERE branch = ?').all(main).map(r => r.id);
  const zoneRows = db.prepare('SELECT * FROM zones WHERE branch = ?').all(main);
  const mkItems = (oid, variant) => {
    const p1 = prods[variant % prods.length], p2 = prods[(variant + 1) % prods.length];
    const q1 = 1 + (variant % 2), q2 = variant % 3 === 0 ? 0.5 : 1;
    const rows = [
      [oid, p1.id, p1.name_ar, q1, p1.unit, p1.price, 0, q1 * p1.price, null],
      [oid, p2.id, p2.name_ar, q2, p2.unit, p2.price, 0, q2 * p2.price, variant % 4 === 0 ? 'بدون بصل' : null],
    ];
    const insI = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, unit, unit_price, discount, total, note) VALUES (?,?,?,?,?,?,?,?,?)');
    let sub = 0;
    for (const row of rows) { insI.run(...row); sub += row[7]; }
    return sub;
  };
  const scenarios = [
    // [hoursAgo, stage, driverIdx, zoneIdx, cod, failedReason]
    [26, 'delivered', 0, 0, 1, null], [25, 'delivered', 1, 1, 1, null], [24, 'delivered', 0, 2, 0, null],
    [23, 'delivered', 2, 0, 1, null], [22, 'delivered', 3, 1, 0, null], [21, 'returned', 1, 3, 1, 'العميل رفض الاستلام'],
    [20, 'failed', 2, 2, 1, 'الهاتف مغلق'],
    // v2.50: أوقات واقعية — معظم الشغال جوه الـETA، وواحد بس متأخر (عشان الأحمر يبقى معناه حقيقي)
    [5, 'delivered', 0, 0, 1, null], [4, 'delivered', 1, 1, 1, null], [0.75, 'out', 2, 2, 1, null],
    [0.9, 'out', 3, 0, 1, null], [0.25, 'assigned', 4, 1, 0, null], [0.1, 'ready', null, 2, 1, null],
    [0.15, 'preparing', null, 0, 1, null], [0.03, 'new', null, 1, 0, null],
  ];
  const insO = db.prepare(`INSERT INTO orders (order_type, customer_id, shift_id, status, kitchen_status, subtotal, discount_amount, discount_percent, vat_amount, total,
      notes, delivery_fee, delivery_address, delivery_phone, urgent, branch, delivery_name, zone, cod, eta_minutes, source, order_label,
      driver_id, delivery_status, assigned_at, out_at, delivered_at, failed_reason, created_at, paid_at)
    VALUES ('delivery', ?, NULL, ?, ?, ?, 0, 0, 0, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'demo-app', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insP = db.prepare('INSERT INTO payments (order_id, method, amount, created_at) VALUES (?,?,?,?)');
  scenarios.forEach(([hrs, stage, di, zi, cod, reason], i) => {
    const cust = custIds[i % custIds.length];
    const zone = zoneRows[zi % zoneRows.length];
    const created = new Date(Date.now() - hrs * 3600000);
    const cs = created.toLocaleString('sv-SE');
    const paid = stage !== 'new';
    const kstat = ['new'].includes(stage) ? 'pending' : ['preparing'].includes(stage) ? 'preparing' : 'done';
    const driver = di != null ? driverIds[di % driverIds.length] : null;
    const assigned = driver ? new Date(created.getTime() + 5 * 60000).toLocaleString('sv-SE') : null;
    const out = ['out', 'delivered', 'failed', 'returned'].includes(stage) ? new Date(created.getTime() + 15 * 60000).toLocaleString('sv-SE') : null;
    const deliv = stage === 'delivered' ? new Date(created.getTime() + (25 + (i % 4) * 7) * 60000).toLocaleString('sv-SE') : null;
    const addr = db.prepare('SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC LIMIT 1').get(cust.id);
    const addrText = addr ? [addr.area, addr.street && ('ش ' + addr.street), addr.building && ('عمارة ' + addr.building), addr.flat && ('شقة ' + addr.flat)].filter(Boolean).join(' · ') : null;
    const r = insO.run(cust.id, paid ? 'paid' : 'held', kstat, 0, 0, zone.fee, addrText, cust.phone, main, cust.name,
      zone.name, cod, zone.eta_minutes, driver, paid ? stage : null, assigned, out, deliv, reason, cs, paid ? cs : null);
    const oid = r.lastInsertRowid;
    const sub = mkItems(oid, i);
    const total = Math.round((sub + zone.fee) * 100) / 100;
    db.prepare('UPDATE orders SET subtotal = ?, total = ? WHERE id = ?').run(sub, total, oid);
    db.prepare("UPDATE orders SET receipt_no = ? || '-' || printf('%06d', ?) WHERE id = ?").run({ b1: 'TN', b2: 'DM', b3: 'MA', 'b4': 'NC' }[main] || 'FH', oid, oid);
    if (paid && stage === 'delivered' && cod) insP.run(oid, 'cash', total, cs);
    if (paid && (!cod || stage !== 'delivered')) insP.run(oid, cod ? 'cash' : 'instapay', total, cs);
  });
  // customer stats reflect the seeded orders
  db.prepare(`UPDATE customers SET
    order_count = (SELECT COUNT(*) FROM orders o WHERE o.customer_id = customers.id AND o.status IN ('paid','partially_returned')),
    total_spent = (SELECT COALESCE(SUM(o.total),0) FROM orders o WHERE o.customer_id = customers.id AND o.status IN ('paid','partially_returned')),
    first_order_at = (SELECT MIN(o.paid_at) FROM orders o WHERE o.customer_id = customers.id AND o.status IN ('paid','partially_returned')),
    last_order_at = (SELECT MAX(o.paid_at) FROM orders o WHERE o.customer_id = customers.id AND o.status IN ('paid','partially_returned'))`).run();
  // one curated VIP regular so the VIP tag/filter is demonstrable (fictional)
  db.prepare(`UPDATE customers SET order_count = 14, total_spent = 18650,
    first_order_at = COALESCE(first_order_at, datetime('now','-90 days')),
    last_order_at = datetime('now','-2 days') WHERE phone_norm = '01001234567'`).run();
  try { db.prepare('UPDATE orders SET demo = 1 WHERE id > ?').run(demoFrom); } catch (e) { /* ignore */ }
  setSetting('mig_delivery_v1', '1');
  console.log('delivery demo seed applied');
}
