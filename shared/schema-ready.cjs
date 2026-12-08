'use strict';
// v2.69 — علامة جاهزية القاعدة.
// كل تطبيق بيكتبها آخر حاجة بعد ما كل الترحيلات تخلص: app_meta.schema_ready = '<app>@<رقم آخر ترحيل>'.
// الزرع (scripts/seed-demo.js) بيستنى الستة كلهم قبل ما يكتب أي صف، بدل ما يستنى عمود عمود ويقع في النص.
function mark(db, app, rev) {
  try {
    db.exec('CREATE TABLE IF NOT EXISTS app_meta(k TEXT PRIMARY KEY, v TEXT)');
    db.prepare("INSERT INTO app_meta(k,v) VALUES('schema_ready',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(app) + '@' + String(rev));
    return true;
  } catch (e) {
    try { console.error('schema_ready(' + app + '): ' + e.message); } catch (_) {}
    return false;
  }
}
module.exports = { mark };
