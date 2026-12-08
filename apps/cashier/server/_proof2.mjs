import fs from 'fs';
import { zTicket, decodeCP1256 } from './escpos.js';
import { buildZ, todayLocal } from './day-close.js';
import { db } from './db.js';
const strip = (buf) => decodeCP1256(buf).replace(/[\x00-\x09\x0b-\x1f]/g, '');
const branch = process.argv[2] || ((db.prepare('SELECT code FROM branches LIMIT 1').get() || {}).code || 'main');
let z = {};
try { z = buildZ(db, branch, todayLocal()) || {}; } catch (e) { console.log('BUILDZ_ERR', e.message); }
fs.mkdirSync('/tmp/proof', { recursive: true });
const txt = strip(zTicket(z, 1, branch, 'نور البحر'));
fs.writeFileSync('/tmp/proof/z_real.txt', txt);
console.log(JSON.stringify({ branch, hasDate: !!z.date, undefinedCount: (txt.match(/undefined/g) || []).length, orders: z.orders }));
