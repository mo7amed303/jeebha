// A bounded, private AuctionsAPI demo snapshot. Never merge third-party listings into official feeds.
const LIMIT=4*1024*1024, SIZE=5, MAX_ROWS=30;
const DOMAINS=new Map([[55686,'AutoInside.co.kr'],[55683,'lotteautoauction.net'],[55613,'fem.encar.com'],[55603,'kcar.com'],[55567,'AutoBell.co.kr'],[55565,'AutoHub.co.kr']]);
const keyOf=env=>typeof env.AUCTIONS_API_KEY==='string'?env.AUCTIONS_API_KEY.trim():'';
const safeText=(v,key,n=200)=>typeof v==='string'&&!v.includes(key)?v.slice(0,n):null;
function safeUrl(v,key){
 if(typeof v!=='string'||v.length>2048||v.includes(key))return null;
 try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!/[?&](api_?key|token|secret|password|key)=/i.test(u.search)?u.href:null}catch{return null}
}
const money=p=>Number.isSafeInteger(p?.price)&&p.price>0&&typeof p.currency?.name==='string'&&p.currency.name.toLowerCase()==='krw'?p.price:null;
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
export function normalizeCars(data,key){
 const rows=new Map();
 for(const car of data.slice(0,SIZE+1)){
  if(!car||typeof car!=='object'||!Array.isArray(car.listings))continue;
  for(const l of car.listings.slice(0,MAX_ROWS)){
   const source=DOMAINS.get(l?.external?.domain?.id),ext=safeText(l?.external?.id,key,100);
   if(!source||!ext||l.archived!==false||l.is_leasing===true)continue;
   const url=safeUrl(l.external.url,key);
   const images=Array.isArray(l.images)?[...new Set(l.images.slice(0,10).map(i=>safeUrl(i?.downloaded,key)||safeUrl(i?.preview,key)||safeUrl(i?.original,key)).filter(Boolean))]:[];
   const price=money(l.price),bid=money(l.current_bid);
   const id=l.external.domain.id+':'+ext;
   const row={id,source,provider:'AuctionsAPI Demo',country:'KR',currency:'KRW',make:safeText(car.brand?.name,key),model:safeText(car.model?.name,key),title:safeText(l.title?.en,key)||[safeText(car.brand?.name,key),safeText(car.model?.name,key)].filter(Boolean).join(' '),year:Number.isInteger(car.year)&&car.year>=1900&&car.year<=2100?car.year:null,odometer_km:Number.isSafeInteger(l.odometer)&&l.odometer>=0?l.odometer:null,price_krw:price,bid_krw:bid,is_auction:l.is_auction===true,buy_now:l.is_auction===false&&price!==null,image_urls:images,source_url:url,auction_at:date(l.auction_at),seen_at:date(l.last_seen_at),updated_at:date(l.updated_at)};
   rows.set(id,row);
   if(rows.size===MAX_ROWS)return [...rows.values()];
  }
 }
 return [...rows.values()];
}
export async function fetchDemo(key,fetcher=(url,options)=>fetch(String(url),options)){
 const url=new URL('https://api.auctionsapi.com/search');
 for(const [k,v] of Object.entries({api_key:key,perPage:SIZE,sort:'newest',currency:'krw',lang:'en',vehicle_type:'automobile'}))url.searchParams.set(k,String(v));
 for(const id of DOMAINS.keys())url.searchParams.append('domains[]',String(id));
 const fail=(status,http_status)=>({status,...(http_status?{http_status}:{})});
 let stage='request';
 try{
  const r=await fetcher(url,{headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(12000)});
  if(r.status>=300&&r.status<400){await r.body?.cancel();return fail('provider_redirect',r.status)}
  stage='response';
  if(!r.ok){await r.body?.cancel();return fail('provider_error',r.status)}
  if(Number(r.headers.get('content-length'))>LIMIT){await r.body?.cancel();return fail('response_too_large',r.status)}
  const reader=r.body?.getReader();if(!reader)return fail('empty_response',r.status);
  let bytes=0,raw='';const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>LIMIT){await reader.cancel();return fail('response_too_large',r.status)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
  let payload;try{payload=JSON.parse(raw)}catch{return fail('non_json_response',r.status)}
  if(!Array.isArray(payload?.data))return fail('invalid_schema',r.status);
  stage='normalization';
  const rows=normalizeCars(payload.data,key);
  if(payload.data.length&&!rows.length)return fail('no_eligible_listings',r.status);
  return {status:'ok',http_status:r.status,cars_received:payload.data.length,rows};
 }catch(e){const error_type=['TypeError','AbortError','TimeoutError','RangeError','Error'].includes(e?.name)?e.name:'Other';return {...fail('connection_error'),stage,error_type}}
}
async function init(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS auctionsapi_demo_state (id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL, checked_at TEXT NOT NULL, result TEXT NOT NULL, vehicles TEXT NOT NULL)').run();
}
const expiresAt=env=>Date.parse(env.AUCTIONS_API_DEMO_EXPIRES||'2026-12-22T00:00:00Z');
const active=env=>Number.isFinite(expiresAt(env))&&Date.now()<expiresAt(env);
const automatic=env=>env.AUCTIONS_API_DEMO_SYNC==='1'&&typeof env.AUCTIONS_API_DEMO_EXPIRES==='string'&&active(env);
export async function probeStatus(env,params=new URLSearchParams()){
 await init(env.DB);
 const row=await env.DB.prepare('SELECT day,checked_at,result,vehicles FROM auctionsapi_demo_state WHERE id=1').first();
 const base={configured:!!keyOf(env),automatic:automatic(env),demo:true,official:false,currency:'KRW'};
 if(!row)return {...base,status:'not_tested',vehicles:[],matched:0};
 const status=JSON.parse(row.result);
 let rows=base.configured&&active(env)&&status.status==='ok'&&Date.now()-Date.parse(row.checked_at)<24*3600000?JSON.parse(row.vehicles):[];
 const max=params.get('max_krw'),source=params.get('source'),q=(params.get('q')||'').toLowerCase().slice(0,100),buy=params.get('buy')==='1',sort=params.get('sort');
 if(max!==null&&(!/^\d+$/.test(max)||!Number.isSafeInteger(Number(max))))throw new RangeError('Invalid price filter');
 rows=rows.filter(v=>(!source||v.source===source)&&(!buy||v.buy_now)&&(!q||[v.make,v.model,v.title].join(' ').toLowerCase().includes(q))&&(max===null||(v.price_krw!==null&&v.price_krw<=Number(max))));
 if(sort==='price_asc')rows.sort((a,b)=>(a.price_krw??Infinity)-(b.price_krw??Infinity));
 else rows.sort((a,b)=>(b.updated_at||'').localeCompare(a.updated_at||''));
 return {...base,day:row.day,checked_at:row.checked_at,...status,vehicles:rows,matched:rows.length};
}
export async function syncDemoProbe(env,{scheduled=false,retryConnection=false}={}){
 const key=keyOf(env);if(!key)return {configured:false,status:'key_required'};
 if(scheduled&&!automatic(env))return {status:'automatic_disabled'};
 // Explicit demo expiry prevents future scheduled or manual calls without a renewed access date.
 if(!active(env))return {status:'demo_expired',configured:true};
 await init(env.DB);
 const now=new Date().toISOString(),day=now.slice(0,10);
 const claim=await env.DB.prepare(`INSERT INTO auctionsapi_demo_state(id,day,checked_at,result,vehicles) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,checked_at=excluded.checked_at,result=CASE WHEN auctionsapi_demo_state.day=excluded.day THEN ? ELSE excluded.result END,vehicles=excluded.vehicles WHERE auctionsapi_demo_state.day<>excluded.day OR (?=1 AND json_extract(auctionsapi_demo_state.result,'$.status')='connection_error' AND COALESCE(json_extract(auctionsapi_demo_state.result,'$.attempts'),1)<2)`).bind(day,now,JSON.stringify({status:'running',attempts:1}),'[]',JSON.stringify({status:'running',attempts:2}),retryConnection?1:0).run();
 if(claim.meta.changes){
  const claimed=await env.DB.prepare('SELECT result FROM auctionsapi_demo_state WHERE id=1').first();
  const attempts=JSON.parse(claimed.result).attempts||1;
  const {rows=[],...result}=await fetchDemo(key);
  const summary={...result,attempts,imported:rows.length,with_images:rows.filter(v=>v.image_urls.length).length,with_prices:rows.filter(v=>v.price_krw!==null).length};
  await env.DB.prepare('UPDATE auctionsapi_demo_state SET checked_at=?,result=?,vehicles=? WHERE id=1 AND day=?').bind(new Date().toISOString(),JSON.stringify(summary),JSON.stringify(rows),day).run();
 }
 return probeStatus(env);
}


// A CI-only, 10-minute capability. It can run the existing bounded import
// and return aggregate checks, never listings or an admin session.
export async function demoSmoke(request,env){
 if(request.method!=='POST')return null;
 const match=typeof env.JEEBHA_DEMO_SMOKE_TOKEN==='string'&&env.JEEBHA_DEMO_SMOKE_TOKEN.match(/^(\d{13}):([a-f0-9]{64})$/);
 const supplied=(request.headers.get('Authorization')||'').match(/^Bearer ([a-f0-9]{64})$/);
 if(!match||!supplied||Number(match[1])<=Date.now()||Number(match[1])>Date.now()+15*60000)return null;
 const enc=new TextEncoder(),expected=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(match[2]))),actual=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(supplied[1])));
 let diff=0;for(let i=0;i<expected.length;i++)diff|=expected[i]^actual[i];if(diff)return null;
 const result=await syncDemoProbe(env,{retryConnection:true});
 const summary=Object.fromEntries(['stage','error_type','attempts','status','configured','automatic','http_status','cars_received','imported','with_images','with_prices','checked_at'].filter(k=>result[k]!==undefined).map(k=>[k,result[k]]));
 if(result.status!=='ok')return summary;
 const rows=result.vehicles||[];
 const candidates=rows.filter(v=>v.buy_now&&v.price_krw!==null);
 const ceiling=candidates.length?Math.min(...candidates.map(v=>v.price_krw)):2000000;
 const filtered=await probeStatus(env,new URLSearchParams('buy=1&max_krw='+ceiling+'&sort=price_asc'));
 return {...summary,stored:rows.length,filtered:filtered.matched,filters_valid:filtered.matched===candidates.filter(v=>v.price_krw<=ceiling).length&&filtered.vehicles.every((v,i,all)=>v.buy_now&&v.price_krw<=ceiling&&(i===0||all[i-1].price_krw<=v.price_krw)),source_scope_valid:rows.every(v=>v.country==='KR'&&v.currency==='KRW'&&[...DOMAINS.values()].includes(v.source))};
}
