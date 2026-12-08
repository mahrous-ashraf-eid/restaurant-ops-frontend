import { db } from './db.js';
try { console.log(JSON.stringify(db.prepare("PRAGMA table_info(branches)").all().map(r=>r.name))); } catch(e){ console.log('ERR', e.message); }
try { console.log(JSON.stringify(db.prepare("SELECT * FROM branches LIMIT 2").all())); } catch(e){ console.log('ERR2', e.message); }
