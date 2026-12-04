// One bounded page per platform per day. No public upstream request endpoint.
export async function initFeed(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS auction_feed (source TEXT PRIMARY KEY, payload TEXT NOT NULL, refreshed_at TEXT NOT NULL)").run();
}
const text=(v,n=200)=>typeof v==='string'?v.slice(0,n):'';
function https(v){try{const u=new URL(v);return u.protocol==='https:'?u.href:null}catch{return null}}
export function normalize(v,source,old,now){
 const lot=String(v.lot_number??'');const price=v.pricing?.buy_now_usd;
 if(!/^\d{1,20}$/.test(lot)||price===null||price===''||!Number.isFinite(Number(price))||Number(price)<=0||Number(price)>=1500||!['open','live'].includes(String(v.auction?.state).toLowerCase())||v.platform!==(source==='Copart'?'copart':'iaai'))return null;
 return {id:source+'-'+lot,source,lot,title:text(v.title)||'Vehicle '+lot,buy_now_cents:Math.round(Number(price)*100),first_seen:old?.first_seen||now,updated_at:now,vin:text(v.vin,30),damage:text(v.condition?.primary_damage),location:text(v.location?.display),image_urls:(Array.isArray(v.media?.thumbs)?v.media.thumbs:[]).slice(0,12).map(https).filter(Boolean),source_url:source==='Copart'?'https://www.copart.com/lot/'+lot:null};
}
export async function syncFeed(env,sourceName){
 if(!env.APIBARA_API_KEY)return;
 await initFeed(env.DB);
 for(const source of [sourceName].filter(x=>['Copart','IAA'].includes(x))){
  try{
   const old=await env.DB.prepare('SELECT payload, refreshed_at FROM auction_feed WHERE source=?').bind(source).first();
   if(old&&old.refreshed_at.slice(0,10)===new Date().toISOString().slice(0,10))continue;
   const query=new URLSearchParams({platform:source==='Copart'?'copart':'iaai',lot_status:'Buy Now',lot_sub_status:'Open',price_max:'1500',per_page:'20'});
   const response=await fetch('https://apibara.tech/api/v1/vehicle-auction/vehicles?'+query,{headers:{Accept:'application/json','X-API-Key':env.APIBARA_API_KEY}});
   if(!response.ok){console.warn('auction sync',source,response.status);continue}
   const data=await response.json();if(!Array.isArray(data.data)){console.warn('unexpected auction response',source);continue}
   const prior=new Map((old?JSON.parse(old.payload):[]).map(v=>[v.lot,v]));const now=new Date().toISOString();
   const rows=data.data.slice(0,20).map(v=>normalize(v,source,prior.get(String(v.lot_number)),now)).filter(Boolean);
   await env.DB.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET payload=excluded.payload,refreshed_at=excluded.refreshed_at').bind(source,JSON.stringify(rows),now).run();
  }catch(e){console.warn('auction sync failed',source)}
 }
}
export async function readFeed(env,filters){
 await initFeed(env.DB);
 const res=await env.DB.prepare('SELECT source,payload,refreshed_at FROM auction_feed').all();
 const snapshots=res.results||[];
 const fresh=snapshots.filter(s=>Date.now()-Date.parse(s.refreshed_at)<36*3600000);
 const rows=fresh.flatMap(s=>JSON.parse(s.payload)).filter(v=>(!filters.source||v.source===filters.source)&&v.buy_now_cents<filters.max*100&&[v.title,v.vin,v.lot].some(x=>String(x).toLowerCase().includes(filters.q.toLowerCase())));
 rows.sort((a,b)=>filters.sort==='price'?a.buy_now_cents-b.buy_now_cents:b.first_seen.localeCompare(a.first_seen));
 return {vehicles:rows,mode:'provider_snapshot',configured:!!env.APIBARA_API_KEY,coverage:'limited_daily_sample',last_sync:snapshots.map(({source,refreshed_at})=>({source,refreshed_at})),stale_sources:snapshots.filter(s=>!fresh.includes(s)).map(s=>s.source)};
}