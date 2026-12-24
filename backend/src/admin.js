import {probeStatus,syncDemoProbe} from './auctionsapi.mjs';
import {providerKey,published,korea,convert,ended} from './korea.js';
import {init, limited, digest, random} from './accounts.js';
import {baseSettings, config, initManagement, pricing, sources, plans, ports, hiddenLots, sourceEnabled} from './management.js';
import {initFeed,syncFeed} from './auction-feed.js';
const validKey=k=>typeof k==='string'&&k.length>=32&&k.length<=256;
const equal=(a,b)=>{let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return n===0};
const num=(v,max=1e8)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max;
const cents=v=>Math.round(v*100);
const str=(v,n=200)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=n;
const id=v=>Number.isSafeInteger(v)&&v>0;
const all=async(db,sql)=>(await db.prepare(sql).all()).results;
export async function adminRoute(req,env,path,json){
 if(!validKey(env.ADMIN_ACCESS_KEY))return json({error:'Admin access is not configured',code:'admin_setup_required'},503);
 const db=env.DB, method=req.method,key=env.ADMIN_ACCESS_KEY;
 await init(db);await initManagement(db);await initFeed(db);
 let body={};
 if(method==='POST'){if(Number(req.headers.get('Content-Length')||0)>16384)return json({error:'Request too large'},413);const raw=await req.text();if(raw.length>16384)return json({error:'Request too large'},413);try{body=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400)}
 if(path==='/admin/login'&&method==='POST'){
  const ip=req.headers.get('CF-Connecting-IP')||'unknown';
  if(await limited(db,'admin:'+await digest(ip),8))return json({error:'Too many attempts. Try again later.'},429);
  if(!validKey(body.password)||!equal(await digest(body.password),await digest(key)))return json({error:'Invalid admin access key'},401);
  const token=random();await db.batch([db.prepare('DELETE FROM jeebha_admin_sessions WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO jeebha_admin_sessions(token_hash,expires) VALUES(?,?)').bind(await digest(token+':'+key),Date.now()+8*3600000)]);return json({token,expires_in:28800})
 }
 const t=(req.headers.get('Authorization')||'').match(/^Bearer ([a-f0-9]{64})$/);
 if(!t)return json({error:'Admin sign in required'},401);
 const tokenHash=await digest(t[1]+':'+key);
 if(!await db.prepare('SELECT token_hash FROM jeebha_admin_sessions WHERE token_hash=? AND expires>?').bind(tokenHash,Date.now()).first())return json({error:'Admin session expired'},401);
 if(path==='/admin/auctionsapi'&&method==='GET'){try{return json(await probeStatus(env,new URL(req.url).searchParams))}catch(e){if(e instanceof RangeError)return json({error:'Invalid max_krw filter'},400);throw e}}
 if(path==='/admin/auctionsapi'&&method==='POST')return json(await syncDemoProbe(env));
 if(path==='/admin/logout'&&method==='POST'){await db.prepare('DELETE FROM jeebha_admin_sessions WHERE token_hash=?').bind(tokenHash).run();return json({ok:true})}
 if(path==='/admin/data'&&method==='GET'){
  const url=new URL(req.url),page=Math.max(0,Math.min(100000,Math.floor(Number(url.searchParams.get('page'))||0))),q=(url.searchParams.get('q')||'').slice(0,254);
  const [p,accounts,counts,snapshot,attempts,hides,quotes,ledger,totals,audit,accountTotal]=await Promise.all([
   pricing(db),db.prepare("SELECT a.id,a.email,a.requested_plan,a.active_plan,a.created_at,COALESCE(m.kind,'customer') kind,COALESCE(m.status,'active') status FROM jeebha_accounts a LEFT JOIN jeebha_account_admin m ON a.id=m.user_id WHERE instr(a.email,?)>0 OR ?='' ORDER BY a.created_at DESC LIMIT 50 OFFSET ?").bind(q,q,page*50).all(),
   all(db,"SELECT a.active_plan,COALESCE(m.kind,'customer') kind,COALESCE(m.status,'active') status,COUNT(*) count FROM jeebha_accounts a LEFT JOIN jeebha_account_admin m ON a.id=m.user_id GROUP BY a.active_plan,kind,status"),
   all(db,'SELECT source,payload,refreshed_at FROM auction_feed'),all(db,'SELECT source,day,status,http_status,matched FROM auction_attempt'),hiddenLots(db),
   all(db,'SELECT q.id,a.email,q.usd,q.lyd,q.created_at FROM jeebha_quotes q LEFT JOIN jeebha_accounts a ON a.id=q.user_id ORDER BY q.id DESC LIMIT 100'),
   all(db,'SELECT * FROM jeebha_ledger ORDER BY entry_date DESC,id DESC LIMIT 100'),
   db.prepare("SELECT (SELECT COUNT(*) FROM jeebha_quotes) quotes, (SELECT COALESCE(SUM(CASE WHEN kind='revenue' THEN amount_cents ELSE 0 END),0) FROM jeebha_ledger) revenue_cents, (SELECT COALESCE(SUM(CASE WHEN kind='expense' THEN amount_cents ELSE 0 END),0) FROM jeebha_ledger) expense_cents").first(),all(db,'SELECT * FROM jeebha_admin_audit ORDER BY id DESC LIMIT 100'),
   db.prepare("SELECT COUNT(*) count FROM jeebha_accounts WHERE instr(email,?)>0 OR ?=''").bind(q,q).first()
  ]);
  const vehicles=snapshot.flatMap(s=>JSON.parse(s.payload).map(v=>({...convert(v,p.settings),published:!!providerKey(env,v.source)&&sourceEnabled(v.source,p.settings)&&published(v.source,p.settings)&&attempts.some(a=>a.source===v.source&&a.status==="ok"),hidden:hides.has(v.id),stale:ended(v.auction_at)||Date.now()-Date.parse(s.refreshed_at)>=36*3600000})));
  return json({...p,accounts:accounts.results,account_total:accountTotal.count,page,counts,vehicles,feeds:sources.map(source=>({source,configured:!!providerKey(env,source),enabled:sourceEnabled(source,p.settings),refreshed_at:snapshot.find(s=>s.source===source)?.refreshed_at??null,...(attempts.find(a=>a.source===source)??{})})),quotes,ledger,totals,audit})
 }
 if(path!=='/admin/action'||method!=='POST')return json({error:'Not found'},404);
 const a=body.action;let target='',ops=[];
 const invalid=()=>json({error:'Invalid values'},400);
 if(a==='account'){
  if(!str(body.id,100)||!['customer','dealer'].includes(body.kind)||!['active','suspended'].includes(body.status)||!plans.includes(body.plan))return invalid();
  if(!await db.prepare('SELECT id FROM jeebha_accounts WHERE id=?').bind(body.id).first())return json({error:'Account not found'},404);
  target=body.id;ops=[db.prepare('INSERT INTO jeebha_account_admin(user_id,kind,status) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET kind=excluded.kind,status=excluded.status').bind(body.id,body.kind,body.status),db.prepare('UPDATE jeebha_accounts SET active_plan=? WHERE id=?').bind(body.plan,body.id)];if(body.status==='suspended')ops.push(db.prepare('DELETE FROM jeebha_sessions WHERE user_id=?').bind(body.id));
 }else if(a==='settings'){
  const s=body.settings;if(!s||Object.keys(baseSettings).some(k=>typeof baseSettings[k]==='boolean'?typeof s[k]!=='boolean':!num(s[k])||(k==='rate'&&s[k]<=0))||s.basic!==0)return invalid();
  const clean=Object.fromEntries(Object.keys(baseSettings).map(k=>[k,s[k]]));ops=[db.prepare('INSERT INTO jeebha_config(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(JSON.stringify(clean))];target='pricing and sources';
 }else if(a==='vehicle'){
  if(!str(body.id,100)||!/^(?:(?:Copart|IAA)-\d{1,20}|(?:Autobell|LOTTE|AuctionWini|OnBid|XAPI)-[a-zA-Z0-9_.-]{1,80})$/.test(body.id)||typeof body.hidden!=='boolean')return invalid();
  target=body.id;ops=[body.hidden?db.prepare('INSERT OR IGNORE INTO jeebha_hidden_lots(id) VALUES(?)').bind(body.id):db.prepare('DELETE FROM jeebha_hidden_lots WHERE id=?').bind(body.id)];
 }else if(a==='shipping'){
  if(!str(body.origin,150)||!ports.includes(body.destination)||!num(body.inland)||!num(body.ocean)||(body.id!=null&&!id(body.id)))return invalid();
  target=body.origin+' / '+body.destination;
  if(body.id!=null)ops=[db.prepare('UPDATE shipping_rates SET origin=?,destination=?,inland_cents=?,ocean_cents=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(body.origin.trim(),body.destination,cents(body.inland),cents(body.ocean),body.id)];
  else ops=[db.prepare('INSERT INTO shipping_rates(origin,destination,inland_cents,ocean_cents) VALUES(?,?,?,?)').bind(body.origin.trim(),body.destination,cents(body.inland),cents(body.ocean))];
 }else if(a==='fee'){
  if(!sources.includes(body.source)||!num(body.min)||!num(body.max)||body.max<body.min||!num(body.fee)||(body.id!=null&&!id(body.id)))return invalid();
  const overlap=await db.prepare('SELECT id FROM auction_fees WHERE source=? AND min_cents<=? AND max_cents>=? AND id<>? LIMIT 1').bind(body.source,cents(body.max),cents(body.min),body.id||0).first();
  if(overlap)return json({error:'Price bracket overlaps an existing bracket'},409);
  target=body.source+' '+body.min+'–'+body.max;
  ops=[body.id!=null?db.prepare('UPDATE auction_fees SET source=?,min_cents=?,max_cents=?,fee_cents=? WHERE id=?').bind(body.source,cents(body.min),cents(body.max),cents(body.fee),body.id):db.prepare('INSERT INTO auction_fees(source,min_cents,max_cents,fee_cents) VALUES(?,?,?,?)').bind(body.source,cents(body.min),cents(body.max),cents(body.fee))];
 }else if(a==='delete_shipping'||a==='delete_fee'||a==='delete_ledger'){
  if(!id(body.id))return invalid();target=String(body.id);
  const table={delete_shipping:'shipping_rates',delete_fee:'auction_fees',delete_ledger:'jeebha_ledger'}[a];ops=[db.prepare('DELETE FROM '+table+' WHERE id=?').bind(body.id)];
 }else if(a==='ledger'){
  if(!['revenue','expense'].includes(body.kind)||!num(body.amount)||body.amount<=0||!str(body.description,250)||!/^\d{4}-\d{2}-\d{2}$/.test(body.date||'')||!Number.isFinite(Date.parse(body.date))||new Date(body.date).toISOString().slice(0,10)!==body.date)return invalid();
  target=body.kind;ops=[db.prepare('INSERT INTO jeebha_ledger(kind,amount_cents,description,entry_date) VALUES(?,?,?,?)').bind(body.kind,cents(body.amount),body.description.trim(),body.date)];
 }else if(a==='sync'){
  if(!sources.includes(body.source))return invalid();if(!(providerKey(env,body.source)))return json({error:'Provider key not configured'},409);if(!sourceEnabled(body.source,await config(db)))return json({error:'Source is disabled'},409);
  await syncFeed(env,body.source);target=body.source;ops=[db.prepare('INSERT INTO jeebha_admin_audit(action,target) VALUES(?,?)').bind(a,target)];await db.batch(ops);return json({ok:true,note:'Provider quota respected (ONBID hourly, USA daily); see sync status.'})
 }else return invalid();
 ops.push(db.prepare('INSERT INTO jeebha_admin_audit(action,target) VALUES(?,?)').bind(a,target));await db.batch(ops);return json({ok:true})
}

