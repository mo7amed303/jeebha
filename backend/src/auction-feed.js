import {providerKey,published,syncKorea,korea,officialKorea,convert,ended} from './korea.js';
import {config,hiddenLots,sourceEnabled} from './management.js';
// One bounded page per platform per day. Daily quota guard shared by scheduled and initial sync.
export async function initFeed(db){
 await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS auction_feed (source TEXT PRIMARY KEY, payload TEXT NOT NULL, refreshed_at TEXT NOT NULL)"),db.prepare("CREATE TABLE IF NOT EXISTS auction_attempt (source TEXT PRIMARY KEY, day TEXT NOT NULL, status TEXT NOT NULL, http_status INTEGER, matched INTEGER)")]);
}
const text=(v,n=200)=>typeof v==='string'?v.slice(0,n):'';
function https(v){try{const u=new URL(v);return u.protocol==='https:'?u.href:null}catch{return null}}
function cents(value){if(value===null||value===undefined||value===''||typeof value==='boolean')return null;const n=Number(value);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null}
export function normalize(v,source,old,now){
 const lot=String(v.lot_number??'');const buy=cents(v.pricing?.buy_now_usd);const bid=cents(v.pricing?.current_bid_usd);
 if(!/^\d{1,20}$/.test(lot)||!['open','live'].includes(String(v.auction?.state).toLowerCase())||v.platform!==(source==='Copart'?'copart':'iaai'))return null;
 return {id:source+'-'+lot,source,lot,title:text(v.title)||'Vehicle '+lot,buy_now_cents:buy>0?buy:null,current_bid_cents:bid,auction_state:String(v.auction?.state),feed_version:2,first_seen:old?.first_seen||now,updated_at:now,vin:text(v.vin,30),damage:text(v.condition?.primary_damage),location:text(v.location?.display),image_urls:(Array.isArray(v.media?.thumbs)?v.media.thumbs:[]).slice(0,12).map(https).filter(Boolean),source_url:source==='Copart'?'https://www.copart.com/lot/'+lot:null};
}
export async function syncFeed(env,sourceName){
 if(korea.includes(sourceName)){if(!providerKey(env,sourceName))return;await initFeed(env.DB);if(sourceEnabled(sourceName,await config(env.DB)))await syncKorea(env,sourceName);return}if(!env.APIBARA_API_KEY)return;
 await initFeed(env.DB);
 const settings=await config(env.DB);
 for(const source of [sourceName].filter(x=>['Copart','IAA'].includes(x)&&sourceEnabled(x,settings))){
  const day=new Date().toISOString().slice(0,10)+':all-v2';
  const claim=await env.DB.prepare("INSERT INTO auction_attempt(source,day,status) VALUES(?,?,'running') ON CONFLICT(source) DO UPDATE SET day=excluded.day,status='running',http_status=NULL,matched=NULL WHERE auction_attempt.day<>excluded.day").bind(source,day).run();
  if(!claim.meta.changes)continue;
  const report=async(status,http=null,matched=null)=>env.DB.prepare('UPDATE auction_attempt SET status=?,http_status=?,matched=? WHERE source=? AND day=?').bind(status,http,matched,source,day).run();
  try{
   const old=await env.DB.prepare('SELECT payload, refreshed_at FROM auction_feed WHERE source=?').bind(source).first();
   
   const query=new URLSearchParams({platform:source==='Copart'?'copart':'iaai',lot_status:'All',lot_sub_status:'Open',per_page:'20'});
   const response=await fetch('https://apibara.tech/api/v1/vehicle-auction/vehicles?'+query,{headers:{Accept:'application/json','X-API-Key':env.APIBARA_API_KEY}});
   if(!response.ok){await report('provider_error',response.status);continue}
   const data=await response.json();if(!Array.isArray(data.data)){await report('unexpected_response',response.status);continue}
   const prior=new Map((old?JSON.parse(old.payload):[]).map(v=>[v.lot,v]));const now=new Date().toISOString();
   const rows=data.data.slice(0,20).map(v=>normalize(v,source,prior.get(String(v.lot_number)),now)).filter(Boolean);
   await env.DB.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET payload=excluded.payload,refreshed_at=excluded.refreshed_at').bind(source,JSON.stringify(rows),now).run();await report('ok',200,rows.length);
  }catch(e){await report('sync_error');}
 }
}
export async function readFeed(env,filters){
 await initFeed(env.DB);
 const settings=await config(env.DB);const hides=await hiddenLots(env.DB);
 const initial=await env.DB.prepare('SELECT source,payload FROM auction_feed').all();
 if(filters.country!=='KR'&&env.APIBARA_API_KEY){const missing=['Copart','IAA'].filter(source=>!initial.results.some(row=>row.source===source&&JSON.parse(row.payload).some(v=>v.feed_version===2)));for(const source of missing)await syncFeed(env,source);}
 const attempts=await env.DB.prepare('SELECT source,day,status,http_status,matched FROM auction_attempt').all();
 const res=await env.DB.prepare('SELECT source,payload,refreshed_at FROM auction_feed').all();
 const kr=filters.country==='KR';
 const scope=s=>(kr?officialKorea.includes(s):!korea.includes(s))&&(!filters.source||s===filters.source);
 const snapshots=(res.results||[]).filter(x=>scope(x.source)&&sourceEnabled(x.source,settings)&&(!kr||published(x.source,settings)&&providerKey(env,x.source)&&attempts.results.some(a=>a.source===x.source&&a.status==='ok')));
 const fresh=snapshots.filter(s=>Date.now()-Date.parse(s.refreshed_at)<36*3600000);
 const price=v=>filters.buy?v.buy_now_cents:(v.current_bid_cents??v.buy_now_cents??v.reference_cents);
 const rows=fresh.flatMap(s=>JSON.parse(s.payload)).map(v=>convert(v.source==='OnBid'&&!settings.onbidPhotos?{...v,image_urls:[]}:v,settings)).filter(v=>!ended(v.auction_at)&&sourceEnabled(v.source,settings)&&!hides.has(v.id)&&(!filters.source||v.source===filters.source)&&(!filters.buy||v.buy_now_cents>0)&&(filters.max===null||(price(v)!==null&&price(v)!==undefined&&price(v)<=filters.max*100))&&[v.title,v.vin,v.lot].some(x=>String(x).toLowerCase().includes(filters.q.toLowerCase())));
 rows.sort((a,b)=>filters.sort==='price'?(price(a)??Infinity)-(price(b)??Infinity):b.first_seen.localeCompare(a.first_seen));
 return {vehicles:rows,...(kr?{official_only:true,official_sources:[{source:'OnBid',authority:'KAMCO/data.go.kr',configured:!!providerKey(env,'OnBid'),status:!providerKey(env,'OnBid')?'key_required':!sourceEnabled('OnBid',settings)?'disabled':!published('OnBid',settings)?'review_required':attempts.results.find(a=>a.source==='OnBid')?.status||'awaiting_sync'}]}:{}),mode:'provider_snapshot',country:kr?'KR':'US',configured:kr?korea.some(s=>scope(s)&&!!providerKey(env,s)):!!env.APIBARA_API_KEY,published:!kr||korea.some(s=>scope(s)&&!!providerKey(env,s)&&published(s,settings)&&sourceEnabled(s,settings)),coverage:kr?'limited_hourly_sample':'limited_daily_sample',sync_status:attempts.results.filter(x=>scope(x.source)).map(({source,status})=>({source,status})),last_sync:snapshots.map(({source,refreshed_at})=>({source,refreshed_at})),stale_sources:snapshots.filter(s=>!fresh.includes(s)).map(s=>s.source)};
}


