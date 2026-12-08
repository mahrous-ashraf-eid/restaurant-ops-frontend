#!/usr/bin/env python3
"""Additive patch for the cost app: accepts warehouse issues (POST /api/events/warehouse-move, key source 'warehouse')
Usage: python3 apply.py /path/to/cost/backend/server.js   (makes server.js.bak first)"""
import sys,shutil
p=sys.argv[1];s=open(p,encoding='utf-8').read()
if 'warehouse-move' in s: print('already patched');sys.exit(0)
shutil.copy(p,p+'.bak')
s=s.replace("hr:['/api/events/attendance','/api/events/labor-cost','/api/summary'],","hr:['/api/events/attendance','/api/events/labor-cost','/api/summary'],warehouse:['/api/events/warehouse-move','/api/stock-by-branch'],",1)
s=s.replace("ordering:'متجر الطلب أونلاين'};","ordering:'متجر الطلب أونلاين',warehouse:'المخزن'};",1)
s=s.replace("const SRC=['owner','cashier','ordering','hr']","const SRC=['owner','cashier','ordering','hr','warehouse']",1)
g0="if(p=='/api/events/sale'||p=='/api/summary'"
assert g0 in s
s=s.replace(g0,"if(p=='/api/stock-by-branch'&&req.method=='GET'&&req.headers['x-fh-key']){const ks=keySource(req.headers['x-fh-key'],p);if(!ks||ks.denied||ks.source!='warehouse')return J({error:'unauthorized'},401);req.user={role:'feed',source:'warehouse'};return J(q('select * from items').map(i=>({item:i.name,unit:i.unit,min:i.min_qty,branches:q('select id,name from branches').map(b=>({branch:b.name,qty:sysQty(b.id,i.id)}))})))}\n"+g0.replace("if(p=='/api/events/sale'","if(p=='/api/events/warehouse-move'||p=='/api/events/sale'",1),1)
#p=='/api/events/sale'||p=='/api/summary'",1)
hook=" if(p=='/api/events/day-close'){"
new=""" if(p=='/api/events/warehouse-move'){if(req.method!='POST')return J({error:'method not allowed'},405);if(req.user.source!='warehouse')return J({error:'warehouse key only'},403);const b=await body(req),bid=brId(b.branch),id=String(b.event_id||''),it=q('select id from items where name=?',String(b.item||''))[0],qty=num(b.qty,1e6),uc=num(b.unit_cost,1e6);if(!bid||!it||!qty||!/^[A-Za-z0-9._:-]{8,80}$/.test(id)||uc===null||b.type!='issue')return J({error:'invalid: event_id, type "issue", branch slug, item (exact name), qty>0, unit_cost'},400);db.exec('CREATE TABLE IF NOT EXISTS wh_moves(event_id TEXT PRIMARY KEY,ts TEXT,branch_id INT,item_id INT,qty REAL,unit_cost REAL)');if(q('select 1 x from wh_moves where event_id=?',id)[0])return J({ok:1,duplicate:true});const s0=stock().find(x=>x.id==it.id);const nq=Math.max(s0.qty,0)+qty;if(uc>0)run('update items set avg_cost=? where id=?',(Math.max(s0.qty,0)*s0.avg_cost+qty*uc)/nq,it.id);run('insert into stock_moves(ts,branch_id,item_id,kind,qty,unit_cost,note) values(?,?,?,?,?,?,?)',new Date().toISOString(),bid,it.id,'in',qty,uc,'وارد من المخزن المركزي');run('insert into wh_moves(event_id,ts,branch_id,item_id,qty,unit_cost) values(?,?,?,?,?,?)',id,new Date().toISOString(),bid,it.id,qty,uc);return J({ok:1,note:'stock added to the branch; the warehouse app is the master of central stock'})}
"""
assert hook in s
s=s.replace(hook,new+hook,1)
open(p,'w',encoding='utf-8').write(s);print('patched')
