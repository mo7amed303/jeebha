// KoreaCarsAPI dealer auctions. Never forward the upstream response or pagination URLs.
import {freeRows} from './korean-free.js';
export const korea=['Autobell','LOTTE','AuctionWini','XAPI','OnBid'];
export function providerKey(env,s){
 return (s==='OnBid'?env.ONBID_SERVICE_KEY:s==='XAPI'?env.XAPIKOREA_API_KEY:korea.includes(s)?env.KOREACARS_API_KEY:env.APIBARA_API_KEY)?.trim()
}
export function published(s,settings){
 return s==='XAPI'?settings.xapiPublic:s==='OnBid'?settings.onbidPublic:!korea.includes(s)||settings.krPublic
}
const domains={Autobell:['auction.autobell.co.kr'],LOTTE:['lotteautoauction.net'],AuctionWini:['auctionwini.com','buyer.auctionwini.com','m.auctionwini.com']};
function host(v){try{return new URL(/^https?:\/\//i.test(v)?v:'https://'+v).hostname.toLowerCase().replace(/^www\./,'')}catch{return ''}}
const match=(source,name)=>domains[source].includes(host(String(name||'')));
const text=v=>typeof v==='string'?v.trim().slice(0,160):'';
const amount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1e12?v:null;
function safe(v,key,source){
 try{const u=new URL(v);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.searchParams.has('api_key')&&!v.includes(key)&&(!source||match(source,u.hostname))&&v.length<=1800)return v}catch{}
 return null
}
export function convert(v,s){
 if(!korea.includes(v.source))return v;
 const usd=x=>x==null?null:v.currency==='USD'?Math.round(x*100):v.currency==='KRW'&&s.krw>0?Math.round(x*100/s.krw):null;
 return {...v,current_bid_cents:usd(v.native_bid),reference_cents:usd(v.native_price),krw_per_usd:s.krw||null}
}
export function normalizeKorea(car,l,source,domainId,key,now,old){
 const e=l?.external,lot=String(e?.id??'');
 if(!/^[a-zA-Z0-9_.-]{1,80}$/.test(lot)||l.is_auction!==true||l.archived!==false||!match(source,e.domain?.name)||Number(e.domain?.id)!==domainId)return null;
 const id=source+'-'+lot,loc=l.location_details;
 const auction=text(l.auction_at);
 if(ended(auction,Date.parse(now)))return null;
 const title=[car.year,text(car.brand?.name),text(car.model?.name)].filter(Boolean).join(' ');
 const currency=text(l.price?.currency?.name).toUpperCase();
 const images=(Array.isArray(l.images)?l.images:[]).filter(x=>x&&!['documents','vin'].includes(x.image_type)).map(x=>[x.downloaded,x.original,x.preview].map(u=>safe(u,key)).find(Boolean)).filter(Boolean).slice(0,10);
 return {id,source,lot,country:'KR',title:text(l.title?.en)||title||text(l.title?.ko)||id,vin:text(car.vin),location:[...new Set([loc?.region?.name,loc?.place?.name].map(text).filter(Boolean))].join(', '),damage:text(l.damage?.name),odometer:amount(l.odometer),auction_at:auction,first_seen:old.get(id)?.first_seen||now,updated_at:now,currency:/^[A-Z]{3}$/.test(currency)?currency:null,native_bid:amount(l.current_bid),native_price:amount(l.price?.price),buy_now_cents:null,current_bid_cents:null,source_url:safe(e.url,key,source),image_urls:images};
}
export function ended(a,now=Date.now()){
 if(!a)return false;
 const time=Date.parse(/^\d{4}-\d\d-\d\d$/.test(a)?a+'T23:59:59+09:00':a);
 return Number.isFinite(time)&&time<now
}
async function request(key,path,params={}){
 const u=new URL('https://api.koreacarsapi.com/'+path);
 for(const [k,v] of Object.entries({...params,lang:'en',api_key:key}))u.searchParams.set(k,v);
 const r=await fetch(u,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Object.assign(Error('provider'),{status:r.status});
 return r.json()
}
export async function syncKorea(env,source){
 const key=providerKey(env,source),db=env.DB;
 if(!key||!korea.includes(source))return;
 const day=new Date().toISOString().slice(0,10);
 const claim=await db.prepare("INSERT INTO auction_attempt(source,day,status) VALUES(?,?,'running') ON CONFLICT(source) DO UPDATE SET day=excluded.day,status='running',http_status=NULL,matched=NULL WHERE auction_attempt.day<>excluded.day").bind(source,day).run();
 if(!claim.meta.changes)return;
 const report=(s,http=null,n=null)=>db.prepare('UPDATE auction_attempt SET status=?,http_status=?,matched=? WHERE source=? AND day=?').bind(s,http,n,source,day).run();
 try{
  const prev=await db.prepare('SELECT payload FROM auction_feed WHERE source=?').bind(source).first();
  const old=new Map(JSON.parse(prev?.payload||'[]').map(v=>[v.id,v])),rows=new Map(),now=new Date().toISOString();
  if(source==='OnBid'||source==='XAPI'){
   for(const row of await freeRows(source,key,now)){
    rows.set(row.id,{...row,updated_at:now,first_seen:old.get(row.id)?.first_seen||now})
   }
  }else{
  const list=await request(key,'domains');
  if(!Array.isArray(list))return report('unexpected_response');
  const domain=list.find(d=>match(source,d.domain)||match(source,d.base_url)||match(source,d.name));
  if(!Number.isInteger(domain?.id))return report('not_in_key',200,0);
  const {data}=await request(key,'cars',{'domains[]':domain.id,is_auction:true,limit:12});
  if(!Array.isArray(data))return report('unexpected_response');
  for(const car of data.slice(0,12))for(const l of car.listings||[]){
   const row=normalizeKorea(car,l,source,domain.id,key,now,old);
   if(row&&rows.size<12)rows.set(row.id,row)
  }
  }
  await db.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET payload=excluded.payload,refreshed_at=excluded.refreshed_at').bind(source,JSON.stringify([...rows.values()]),now).run();
  await report('ok',200,rows.size)
 }catch(e){await report(e.status?'provider_error':'sync_error',e.status||null)}
}
