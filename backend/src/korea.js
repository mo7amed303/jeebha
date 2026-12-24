// Official-only Korean feed. Legacy source names remain recognized for existing
// database records and saved URLs, but their keys cannot be used or published.
import {freeRows} from './korean-free.js';
export const korea=['Autobell','LOTTE','AuctionWini','XAPI','OnBid'];
export const officialKorea=['OnBid'];
export function providerKey(env,s){
 return (s==='OnBid'?env.ONBID_SERVICE_KEY:korea.includes(s)?undefined:env.APIBARA_API_KEY)?.trim()
}
export function published(s,settings){
 return s==='OnBid'?settings.onbidPublic:!korea.includes(s)
}
export function convert(v,s){
 if(!korea.includes(v.source))return v;
 const usd=x=>x==null?null:v.currency==='USD'?Math.round(x*100):v.currency==='KRW'&&s.krw>0?Math.round(x*100/s.krw):null;
 return {...v,current_bid_cents:usd(v.native_bid),reference_cents:usd(v.native_price),krw_per_usd:s.krw||null}
}
export function ended(a,now=Date.now()){
 if(!a)return false;
 const time=Date.parse(/^\d{4}-\d\d-\d\d$/.test(a)?a+'T23:59:59+09:00':a);
 return Number.isFinite(time)&&time<now
}
export async function syncKorea(env,source){
 if(!officialKorea.includes(source))return;
 const key=providerKey(env,source),db=env.DB;
 if(!key)return;
 const day=new Date().toISOString().slice(0,13);
 // Atomic claim: manual and scheduled ONBID sync share one attempt per UTC hour.
 // Two requests per hour (48 per day) keep this well below the documented free quota.
 const claim=await db.prepare("INSERT INTO auction_attempt(source,day,status) VALUES(?,?,'running') ON CONFLICT(source) DO UPDATE SET day=excluded.day,status='running',http_status=NULL,matched=NULL WHERE auction_attempt.day<>excluded.day").bind(source,day).run();
 if(!claim.meta.changes)return;
 const report=(s,http=null,n=null)=>db.prepare('UPDATE auction_attempt SET status=?,http_status=?,matched=? WHERE source=? AND day=?').bind(s,http,n,source,day).run();
 try {
  const prev=await db.prepare('SELECT payload FROM auction_feed WHERE source=?').bind(source).first();
  const old=new Map(JSON.parse(prev?.payload||'[]').map(v=>[v.id,v])),rows=new Map(),now=new Date().toISOString();
  for(const row of await freeRows(source,key,now)){
   rows.set(row.id,{...row,updated_at:now,first_seen:old.get(row.id)?.first_seen||now})
  }
  await db.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET payload=excluded.payload,refreshed_at=excluded.refreshed_at').bind(source,JSON.stringify([...rows.values()]),now).run();
  await report('ok',200,rows.size)
 }catch(e){await report(e.providerCode?'onbid_error_'+e.providerCode:e.status?'provider_error':'sync_error',e.status||null)}
}

