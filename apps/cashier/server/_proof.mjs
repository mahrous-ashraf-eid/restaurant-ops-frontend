import fs from 'fs';
import { receiptTicket, stationTicket, zTicket, decodeCP1256 } from './escpos.js';

const strip = (buf) => decodeCP1256(buf).replace(/[\x00-\x09\x0b-\x1f]/g, '').replace(/\x0a/g, '\n');
const settings = { store_name_ar: 'نور البحر', store_name_en: 'Nour El Bahr', receipt_footer_ar: 'شكراً لزيارتكم نور البحر', hotline: '17878', tax_reg_no: '' };
const order = {
  receipt_no: 'TN-000044', daily_seq: 44, order_type: 'dine_in', table_name: 'طاولة 4', floor_name: 'الدور الأول',
  cashier_name: 'محمد أمين', captain_name: 'أحمد', created_at: new Date().toISOString(),
  items: [{ name: 'شوربة سيفود', qty: 2, unit_price: 90, vat_rate: 14 }, { name: 'سمك بلطي مشوي', qty: 1, unit_price: 320, vat_rate: 14 }],
  total: 500, subtotal: 500, discount_amount: 0, payments: [{ method: 'cash', amount: 500 }],
};
const z = { from: '2026-12-06T06:00:00', to: '2026-12-07T02:00:00', orders: 5, gross: 5800, net: 5087.72, vat: 712.28, by_type: [{ type: 'dine_in', count: 5, total: 5800 }], by_pay: [{ method: 'cash', total: 5800 }], discounts: 0, refunds: 0 };

fs.mkdirSync('/tmp/proof', { recursive: true });
const out = {
  kitchen: strip(stationTicket(order, order.items.map(i => ({ ...i, station: 'kitchen' })), 'المطبخ', {})),
  receipt_real: strip(receiptTicket(order, settings, 'الفرع الرئيسي', {}, false)),
  receipt_demo: strip(receiptTicket(order, settings, 'الفرع الرئيسي', {}, true)),
  z_real: strip(zTicket(z, 1, 'الفرع الرئيسي', 'نور البحر')),
};
for (const [k, v] of Object.entries(out)) fs.writeFileSync('/tmp/proof/' + k + '.txt', v);
console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { lines: v.split('\n').length, demoLine: /نسخة تجريبية/.test(v) }]))));
