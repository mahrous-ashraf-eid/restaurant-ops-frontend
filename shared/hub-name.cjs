'use strict';
/* v3.50: اسم العرض من مصدر واحد — قاعدة الهب (data/auth.db). أي تطبيق بيسأل بالـusername
   وبياخد الاسم الحقيقي، ولو مش موجود بيرجع null عشان التطبيق يستخدم اللي عنده. */
const path = require('path');
let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) { DatabaseSync = null; }
const P = process.env.HUB_DB || path.join(__dirname, '..', 'data', 'auth.db');
let db = null;
function hubName(username) {
  try {
    if (!username || !DatabaseSync) return null;
    if (!db) db = new DatabaseSync(P, { readOnly: true });
    const r = db.prepare('SELECT name FROM users WHERE username = ?').get(String(username).trim());
    const n = r && r.name ? String(r.name).trim() : '';
    return n || null;
  } catch (e) { return null; }
}
module.exports = { hubName };
