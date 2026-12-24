import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../src/index.js';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 const db={prepare(query){let params=[];return {bind(...args){params=args;return this},async first(){return sql.prepare(query).get(...params)||null},async all(){return {results:sql.prepare(query).all(...params)}},async run(){const ans=sql.prepare(query).run(...params);return {meta:{changes:Number(ans.changes)}}}}},async batch(statements){sql.exec('BEGIN');try{const result=[];for(const stmt of statements)result.push(await stmt.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}};
 const env={DB:db,ADMIN_ACCESS_KEY:'test-only-secret-access-key-1234567890'};
 async function call(path,body,token){const r=await worker.fetch(new Request('https://worker.example'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)}),env);return {status:r.status,body:await r.json()}}
 return {sql,db,env,call}
}
test('Admin auth, real data, pricing, user suspension, estimates, ledger and feed settings',async()=>{
 const {sql,env,call}=fixture();
 assert.equal((await call('/health')).status,200);
 assert.equal((await call('/admin/data')).status,401);
 assert.equal((await call('/admin/login',{password:'not-the-right-access-key-123456789'})).status,401);
 const reg=await call('/account/register',{email:'test@example.com',password:'not-real-password-123',plan:'gold'});assert.equal(reg.status,201);const user=reg.body;
 assert.equal((await call('/admin/data',undefined,user.token)).status,401);
 const admin=await call('/admin/login',{password:env.ADMIN_ACCESS_KEY});assert.equal(admin.status,200);const token=admin.body.token;
 let overview=await call('/admin/data',undefined,token);assert.equal(overview.status,200,JSON.stringify(overview));assert.equal(overview.body.accounts.length,1);assert.equal(overview.body.accounts[0].requested_plan,'gold');assert(!('password_hash' in overview.body.accounts[0]));
 const act=(body)=>call('/admin/action',body,token);
 assert.equal((await act({action:'account',id:user.user.id,kind:'dealer',status:'active',plan:'gold'})).status,200);
 assert.equal((await call('/account/me',undefined,user.token)).body.user.active_plan,'gold');
 assert.equal((await act({action:'shipping',origin:'*',destination:'Tripoli',inland:150,ocean:600})).status,200);
 assert.equal((await act({action:'fee',source:'Copart',min:0,max:1500,fee:200})).status,200);
 assert.equal((await act({action:'fee',source:'Copart',min:100,max:200,fee:100})).status,409);
 const settings=overview.body.settings;settings.rate=8;settings.copart=false;settings.customs=100;
 assert.equal((await act({action:'settings',settings})).status,200);
 const pricing=await call('/pricing');assert.equal(pricing.status,200);assert.equal(pricing.body.settings.rate,8);assert.equal(pricing.body.rates[0].inland_cents,15000);
 const calc=await call('/account/calculate',{price:1000,fee:200,gate:50,broker:50,land:150,sea:600,other:0,customs:100,rate:8},user.token);assert.equal(calc.status,200);assert.equal(calc.body.usd,2150);assert.equal(calc.body.lyd,17200);
 assert.equal((await act({action:'ledger',kind:'revenue',amount:150,description:'Test invoice',date:'2026-12-19'})).status,200);
 assert.equal((await act({action:'ledger',kind:'expense',amount:50,description:'Test expense',date:'2026-12-19'})).status,200);
 sql.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?)').run('Copart',JSON.stringify([{id:'Copart-123',source:'Copart',title:'Example',lot:'123',feed_version:2,first_seen:new Date().toISOString(),vin:'',buy_now_cents:10000}]),new Date().toISOString());
 assert.equal((await call('/vehicles')).body.vehicles.length,0);
 settings.copart=true;assert.equal((await act({action:'settings',settings})).status,200);assert.equal((await call('/vehicles')).body.vehicles.length,1);
 assert.equal((await act({action:'vehicle',id:'Copart-123',hidden:true})).status,200);assert.equal((await call('/vehicles')).body.vehicles.length,0);
 assert.equal((await act({action:'account',id:user.user.id,kind:'dealer',status:'suspended',plan:'gold'})).status,200);
 assert.equal((await call('/account/me',undefined,user.token)).status,401);
 assert.equal((await call('/account/login',{email:'test@example.com',password:'not-real-password-123'})).status,401);
 overview=await call('/admin/data',undefined,token);assert.equal(overview.body.totals.quotes,1);assert.equal(overview.body.totals.revenue_cents,15000);assert.equal(overview.body.totals.expense_cents,5000);assert.equal(overview.body.accounts[0].status,'suspended');assert.equal(overview.body.vehicles[0].hidden,true);
 assert.equal((await call('/admin/logout',{},token)).status,200);assert.equal((await call('/admin/data',undefined,token)).status,401);
 delete env.ADMIN_ACCESS_KEY;assert.equal((await call('/admin/data')).status,503);assert.equal((await call('/pricing')).status,200);
});
test('Korean sources are official-only even with legacy provider keys and settings',async t=>{
 const {env,call,sql}=fixture();
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 const act=b=>call('/admin/action',b,token);
 env.KOREACARS_API_KEY='fixture-secret';env.XAPIKOREA_API_KEY='legacy-xapi';
 const calls=[];
 t.mock.method(globalThis,'fetch',async u=>{calls.push(String(u));throw Error('No unofficial requests allowed')});
 const overview=(await call('/admin/data',undefined,token)).body;
 assert.equal((await act({action:'settings',settings:{...overview.settings,krPublic:true,autobell:true,lotte:true,auctionwini:true,xapi:true,xapiPublic:true}})).status,200);
 for(const source of ['Autobell','LOTTE','AuctionWini','XAPI']) {
  assert.equal((await act({action:'sync',source})).status,409);
  sql.prepare('INSERT INTO auction_feed(source,payload,refreshed_at) VALUES(?,?,?)').run(source,JSON.stringify([{source,id:source+'-1',title:'Legacy',first_seen:new Date().toISOString()}]),new Date().toISOString());
  sql.prepare("INSERT INTO auction_attempt(source,day,status) VALUES(?,?,'ok')").run(source,new Date().toISOString().slice(0,10));
 }
 const work=[];await worker.scheduled({scheduledTime:Date.parse('2026-01-01T07:00:00Z')},env,{waitUntil:p=>work.push(p)});await Promise.all(work);
 const read=(await call('/vehicles?country=KR')).body;
 assert.equal(read.official_only,true);assert.equal(read.configured,false);assert.equal(read.vehicles.length,0);assert.equal(read.official_sources[0].status,'key_required');assert.equal(calls.length,0);
 assert.equal((await call('/vehicles?country=KR&source=IAA')).status,400);
});
test('ONBID official list: both contract flags, unique current records and bounded sync',async t=>{
 const {env,call,sql}=fixture();
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 const act=b=>call('/admin/action',b,token);
 const read=async query=>(await call('/vehicles?country=KR&'+query)).body;
 assert.equal((await act({action:'sync',source:'OnBid'})).status,409);
 env.ONBID_SERVICE_KEY='demo-onbid-key';
 env.XAPIKOREA_API_KEY='legacy-test-key';
 const calls=[];
 t.mock.method(globalThis,'fetch',async input=>{
  const u=new URL(input);assert.equal(u.hostname,'apis.data.go.kr');
  assert.equal(u.pathname,'/B010003/OnbidCarListSrvc2/getCarCltrList2');
  assert.equal(u.searchParams.get('serviceKey'),env.ONBID_SERVICE_KEY);
  const flag=u.searchParams.get('pvctTrgtYn');calls.push(flag);
  const item={cltrMngNo:'2026-08',pbctCdtnNo:11,cltrBidEndDt:'209912311300',lowstBidPrcIndctCont:'1,500,000 원',onbidCltrNm:'Kia K5',drvDstc:31000,thnlImgUrlAdr:'https://example.org/photo.jpg'};
  return Response.json({response:{header:{resultCode:'00'},body:{totalCount:2,items:{item:flag==='N'?[item,{...item,cltrBidEndDt:'20141231120000',pbctCdtnNo:12}]:[{...item,cltrMngNo:'2026-09',pbctCdtnNo:13,lowstBidPrcIndctCont:'비공개'}]}}}})
 });
 for(const _ of [1,2]){const work=[];await worker.scheduled({scheduledTime:Date.parse('2026-01-01T07:00:00Z')},env,{waitUntil:p=>work.push(p)});await Promise.all(work)}
 assert.deepEqual(calls,['N','Y']);
 await act({action:'sync',source:'OnBid'});assert.deepEqual(calls,['N','Y']);
 // Simulate an earlier slot: a later non-US scheduled invocation must fetch ONBID again.
 sql.exec("UPDATE auction_attempt SET day='2000-01-01T00' WHERE source='OnBid'");
 const work=[];await worker.scheduled({scheduledTime:Date.parse('2026-01-01T08:00:00Z')},env,{waitUntil:p=>work.push(p)});await Promise.all(work);
 assert.deepEqual(calls,['N','Y','N','Y']);
 const data=await read('');assert.equal(data.vehicles.length,2);assert.equal(data.official_sources[0].status,'ok');
 const n=data.vehicles.find(v=>!v.private_contract_possible),y=data.vehicles.find(v=>v.private_contract_possible);
 assert.equal(n.data_authority,'KAMCO/data.go.kr');assert.equal(n.native_price,1500000);assert.equal(n.native_bid,null);assert.equal(n.auction_at,'2099-12-31T13:00:00+09:00');assert.deepEqual(n.image_urls,[]);
 assert.equal(y.native_price,null);assert.equal(y.buy_now_cents,null);assert.equal((await read('buy=1')).vehicles.length,0);
 const view=(await call('/admin/data',undefined,token)).body;assert(!JSON.stringify(view).includes(env.ONBID_SERVICE_KEY));
 assert.equal((await act({action:'settings',settings:{...view.settings,krw:1500,onbidPhotos:true}})).status,200);
 const filtered=await read('max=1500');assert.equal(filtered.vehicles.length,1);assert.equal(filtered.vehicles[0].reference_cents,100000);assert.deepEqual(filtered.vehicles[0].image_urls,['https://example.org/photo.jpg']);
 assert.equal((await act({action:'vehicle',id:n.id,hidden:true})).status,200);
 assert.equal((await read('')).vehicles.length,1);
 sql.exec("UPDATE auction_feed SET refreshed_at='2021-01-01'");assert.equal((await read('')).vehicles.length,0);
 delete env.ONBID_SERVICE_KEY;assert.equal((await read('source=OnBid')).configured,false);
});
test('ONBID error inside HTTP 200 is not reported as successful data',async t=>{
 const {env,call}=fixture();env.ONBID_SERVICE_KEY='demo-onbid-key';
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 t.mock.method(globalThis,'fetch',async()=>Response.json({response:{header:{resultCode:'30',resultMsg:'invalid key demo-onbid-key'}}}));
 await call('/admin/action',{action:'sync',source:'OnBid'},token);
 const data=(await call('/vehicles?country=KR')).body;
 assert.equal(data.official_sources[0].status,'onbid_error_30');assert.equal(data.vehicles.length,0);assert(!JSON.stringify(data).includes(env.ONBID_SERVICE_KEY));
});

test('AuctionsAPI demo diagnostics are admin-only and never publish catalog records',async t=>{
 const {env,call}=fixture();env.AUCTIONS_API_KEY='fixture-demo-key';env.AUCTIONS_API_DEMO_EXPIRES='2099-01-01T00:00:00Z';
 let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({data:[{brand:{name:'Kia'},listings:[{external:{id:'1',domain:{id:55613}},archived:false,is_auction:false,price:{price:123,currency:{name:'krw'}}}]}]})});
 assert.equal((await call('/admin/auctionsapi')).status,401);
 assert.equal((await call('/admin/auctionsapi',{})).status,401);
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 assert.equal((await call('/admin/auctionsapi',undefined,token)).body.status,'not_tested');
 assert.equal((await call('/admin/auctionsapi',{},token)).body.status,'ok');
 assert.equal((await call('/admin/auctionsapi',{},token)).body.status,'ok');
 assert.equal(requests,1);
 assert.equal((await call('/admin/auctionsapi?buy=1&max_krw=200',undefined,token)).body.matched,1);
 assert.equal((await call('/admin/auctionsapi?max_krw=-1',undefined,token)).status,400);
 assert.equal((await call('/vehicles')).body.vehicles.length,0);
 assert.equal((await call('/vehicles?country=KR')).body.official_only,true);
 assert(!JSON.stringify((await call('/admin/auctionsapi',undefined,token)).body).includes(env.AUCTIONS_API_KEY));
});


test('temporary deployment smoke capability is scoped, expiring and redacted',async t=>{
 const {env,call}=fixture();env.AUCTIONS_API_KEY='fixture-demo-key';env.AUCTIONS_API_DEMO_EXPIRES='2099-01-01T00:00:00Z';
 const key='a'.repeat(64),wrong='b'.repeat(64);
 let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({data:[{brand:{name:'Kia'},listings:[{external:{id:'1',domain:{id:55613}},archived:false,is_auction:false,price:{price:123,currency:{name:'krw'}},images:[{preview:'https://example.org/a.jpg'}]}]}]})});
 const path='/internal/auctionsapi-demo-smoke';
 assert.equal((await call(path,{},key)).status,404);
 env.JEEBHA_DEMO_SMOKE_TOKEN=(Date.now()+600000)+':'+key;
 assert.equal((await call(path,{},wrong)).status,404);assert.equal((await call(path,undefined,key)).status,404);
 const res=await call(path,{},key);assert.equal(res.status,200);assert.equal(res.body.status,'ok');assert.equal(res.body.stored,1);assert.equal(res.body.with_images,1);assert.equal(res.body.filters_valid,true);assert.equal(res.body.filtered,1);assert.equal(res.body.source_scope_valid,true);assert(!('vehicles' in res.body));assert(!JSON.stringify(res.body).includes(key));assert.equal(requests,1);
 assert.equal((await call('/admin/auctionsapi',undefined,key)).status,401);
 await call(path,{},key);assert.equal(requests,1);
 env.JEEBHA_DEMO_SMOKE_TOKEN=(Date.now()-1000)+':'+key;assert.equal((await call(path,{},key)).status,404);
 delete env.JEEBHA_DEMO_SMOKE_TOKEN;assert.equal((await call(path,{},key)).status,404);
});
test('production diagnostics allow only a single retry after a connection error',async t=>{
 const {env,call}=fixture();env.AUCTIONS_API_KEY='fixture-demo-key';env.AUCTIONS_API_DEMO_EXPIRES='2099-01-01T00:00:00Z';
 const key='a'.repeat(64);env.JEEBHA_DEMO_SMOKE_TOKEN=(Date.now()+600000)+':'+key;
 let attempts=0;t.mock.method(globalThis,'fetch',async()=>{attempts++;throw new TypeError('fixture error not for logs')});
 const path='/internal/auctionsapi-demo-smoke';
 const first=await call(path,{},key);assert.equal(first.body.attempts,1);assert.equal(first.body.stage,'request');
 const second=await call(path,{},key);assert.equal(second.body.attempts,2);assert.equal(second.body.error_type,'TypeError');
 const third=await call(path,{},key);assert.equal(third.body.attempts,2);assert.equal(attempts,2);assert(!JSON.stringify(third.body).includes('fixture error'));
});
