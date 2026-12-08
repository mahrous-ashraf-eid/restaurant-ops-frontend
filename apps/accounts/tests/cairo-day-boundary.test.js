// The cashier stamps its sale events with ts = new Date().toISOString() (UTC). The ledger day must be the
// Cairo calendar day: before the fix, a sale paid 00:00-02:00 Cairo was booked to the previous day.
const fs = require('fs'), os = require('os'), path = require('path');
const acc = require('../server.js');
const db = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acc-day-')), 't.db');
const d = acc.openDb(db);
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : (fail++, console.log('FAIL', n)); };
const sale = (id, ts, extra) => acc.postSale(d, { event_id: id, branch: 'b1', ts, total: 100, order_type: 'dine_in', status: 'paid', payments: [{ method: 'cash', amount: 100 }], ...(extra || {}) });
const dayOf = (id) => (d.prepare('select day from journals where event_id=?').get(id) || {}).day;

sale('day-a-000001', '2026-12-05T22:30:00.000Z'); // 00:30 Cairo, Dec 6 (winter, UTC+2)
ok('sale at 00:30 Cairo Dec 6 is booked on Dec 6', dayOf('day-a-000001') === '2026-12-06');
sale('day-b-000001', '2026-12-05T21:30:00.000Z'); // 23:30 Cairo, Dec 5
ok('sale at 23:30 Cairo Dec 5 stays on Dec 5', dayOf('day-b-000001') === '2026-12-05');
sale('day-c-000001', '2026-12-05T23:30:00.000Z'); // 01:30 Cairo, Dec 6
ok('sale at 01:30 Cairo Dec 6 is booked on Dec 6', dayOf('day-c-000001') === '2026-12-06');
sale('day-d-000001', '2026-12-05T10:00:00.000Z'); // 12:00 Cairo, Dec 5
ok('midday sale keeps its Cairo day', dayOf('day-d-000001') === '2026-12-05');
sale('day-e-000001', '2026-07-04T21:30:00.000Z'); // 00:30 Cairo, Jul 5 (summer DST, UTC+3)
ok('summer DST: 00:30 Cairo Jul 5 is booked on Jul 5', dayOf('day-e-000001') === '2026-07-05');
sale('day-f-000001', '2026-12-05T22:30:00.000Z', { day: '2026-12-07' }); // an explicit local day from the sender wins
ok('an explicit day from the sender is not shifted', dayOf('day-f-000001') === '2026-12-07');
console.log(pass + '/' + (pass + fail) + ' passed');
if (fail) process.exit(1);
