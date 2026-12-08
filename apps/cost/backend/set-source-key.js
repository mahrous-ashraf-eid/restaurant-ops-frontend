// Local admin script (not an HTTP route). Registers the hash of a chosen inter-app key for one source.
// Usage: FH_NEW_KEY='<24-120 chars A-Za-z0-9._->' COST_DB=/tmp/t.db node set-source-key.js owner
// Stores only the sha256 hash. Touches only that source's api_keys row (+ one audit line). Never prints the key.
const {DatabaseSync}=require('node:sqlite');const crypto=require('crypto');
const src=process.argv[2],key=process.env.FH_NEW_KEY||'';
if(!['cashier','owner','hr','ordering','warehouse'].includes(src)){console.error('unknown source');process.exit(2)}
if(!/^[A-Za-z0-9._-]{24,120}$/.test(key)){console.error('key must be 24-120 chars of A-Za-z0-9._-');process.exit(2)}
const db=new DatabaseSync(process.env.COST_DB||'./cost.db');db.exec('PRAGMA busy_timeout=5000');
const now=new Date().toISOString(),h=crypto.createHash('sha256').update(key).digest('hex');
db.prepare('insert into api_keys(source,hash,created,rotated,active) values(?,?,?,?,1) on conflict(source) do update set hash=excluded.hash,rotated=excluded.rotated,active=1').run(src,h,now,now);
db.prepare('insert into audit(ts,action,detail) values(?,?,?)').run(now,'key_set_local','source '+src+' key set via local script');
console.log('ok: '+src+' key registered (hash only)');
