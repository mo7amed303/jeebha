// Demo catalog diagnostics only. No vehicle is published until schema and rights are verified.
const LIMIT=1024*1024;
const keyOf=env=>typeof env.AUCTIONS_API_KEY==='string'?env.AUCTIONS_API_KEY.trim():'';
const fields=(obj,key)=>obj&&typeof obj==='object'&&!Array.isArray(obj)?Object.keys(obj).filter(k=>/^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/.test(k)&&!k.includes(key)&&!/(secret|token|password|api_?key)/i.test(k)).slice(0,40):[];
export async function inspectCatalog(key,fetcher=fetch){
 const url=new URL('https://api.auctionsapi.com/catalog');url.searchParams.set('key',key);
 try{
  const r=await fetcher(url,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!r.ok){await r.body?.cancel();return {status:'provider_error',http_status:r.status}}
  if(Number(r.headers.get('content-length'))>LIMIT){await r.body?.cancel();return {status:'response_too_large',http_status:r.status}}
  const reader=r.body?.getReader();if(!reader)return {status:'empty_response',http_status:r.status};
  let bytes=0,raw='';const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>LIMIT){await reader.cancel();return {status:'response_too_large',http_status:r.status}}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
  let data;try{data=JSON.parse(raw)}catch{return {status:'non_json_response',http_status:r.status}}
  const arrays=Array.isArray(data)?[['root',data]]:fields(data,key).filter(k=>Array.isArray(data[k])).map(k=>[k,data[k]]);
  return {status:'schema_review_required',http_status:r.status,root_fields:fields(data,key),arrays:arrays.map(([name,rows])=>({name,count:rows.length,fields:fields(rows.find(x=>x&&typeof x==='object'&&!Array.isArray(x)),key)}))};
 }catch{return {status:'connection_error'}}
}
async function init(db){await db.prepare('CREATE TABLE IF NOT EXISTS auctionsapi_demo_probe (id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL, checked_at TEXT NOT NULL, result TEXT NOT NULL)').run()}
export async function probeStatus(env){
 await init(env.DB);const row=await env.DB.prepare('SELECT day,checked_at,result FROM auctionsapi_demo_probe WHERE id=1').first();
 return {configured:!!keyOf(env),automatic:env.AUCTIONS_API_DEMO_SYNC==='1',...(row?{day:row.day,checked_at:row.checked_at,...JSON.parse(row.result)}:{status:'not_tested'})};
}
export async function syncDemoProbe(env){
 const key=keyOf(env);if(!key)return {configured:false,status:'key_required'};
 await init(env.DB);const now=new Date().toISOString(),day=now.slice(0,10);
 const claim=await env.DB.prepare('INSERT INTO auctionsapi_demo_probe(id,day,checked_at,result) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,checked_at=excluded.checked_at,result=excluded.result WHERE auctionsapi_demo_probe.day<>excluded.day').bind(day,now,JSON.stringify({status:'running'})).run();
 if(claim.meta.changes){const result=await inspectCatalog(key);await env.DB.prepare('UPDATE auctionsapi_demo_probe SET checked_at=?,result=? WHERE id=1 AND day=?').bind(new Date().toISOString(),JSON.stringify(result),day).run()}
 return probeStatus(env);
}
