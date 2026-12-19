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
test('Korean domain selection, private review, native currency and publication',async t=>{
 const {env,call}=fixture();
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 const act=b=>call('/admin/action',b,token);
 const read=()=>call('/vehicles?country=KR');
 assert.equal((await read()).body.configured,false);
 assert.equal((await call('/vehicles?country=KR&source=IAA')).status,400);
 env.KOREACARS_API_KEY='fixture-secret';
 const domains=[{id:80,domain:'auction.autobell.co.kr'},{id:95,domain:'lotteautoauction.net'},{id:82,domain:'autowini.com'}];
 const calls=[];
 t.mock.method(globalThis,'fetch',async u=>{
  calls.push(u.pathname);assert.equal(u.searchParams.get('api_key'),env.KOREACARS_API_KEY);
  if(u.pathname==='/domains')return Response.json(domains);
  const domain=domains.find(d=>String(d.id)===u.searchParams.get('domains[]'));
  assert.equal(u.searchParams.get('is_auction'),'true');
  const lot={external:{id:'a-5',domain:{name:domain.domain,id:domain.id},url:'https://'+domain.domain+'/lot'},archived:false,is_auction:true,price:{price:3000000,currency:{name:'krw'}},current_bid:1500000,images:[{original:'https://example.org/car.jpg'},{original:'https://example.org/?api_key=fixture-secret'}]};
  return Response.json({data:[{brand:{name:'Kia'},model:{name:'K5'},listings:[{...lot,archived:true},{...lot,external:{...lot.external,id:'old'},auction_at:'2000-01-01'},{...lot,is_auction:false},lot]}]})
 });
 for(const source of ['Autobell','LOTTE','AuctionWini','LOTTE'])assert.equal((await act({action:'sync',source})).status,200);
 assert.equal(calls.length,5);assert.equal((await read()).body.vehicles.length,0);
 const view=(await call('/admin/data',undefined,token)).body;
 assert.equal(view.vehicles.length,2);assert.equal(view.feeds.find(x=>x.source==='AuctionWini').status,'not_in_key');
 assert.equal(view.vehicles[0].current_bid_cents,null);
 assert.equal((await act({action:'settings',settings:{...view.settings,krPublic:true,krw:1500}})).status,200);
 const feed=(await read()).body;assert.equal(feed.vehicles.length,2);assert(!JSON.stringify(feed).includes('fixture-secret'));
 assert.equal(feed.vehicles[0].current_bid_cents,100000);assert.equal(feed.vehicles[0].image_urls.length,1);assert.equal(feed.vehicles[0].buy_now_cents,null);
 assert.equal((await call('/vehicles?country=KR&max=999')).body.vehicles.length,0);
 assert.equal((await call('/vehicles')).body.vehicles.length,0);
 assert.equal((await act({action:'vehicle',id:'LOTTE-a-5',hidden:true})).status,200);
 assert.equal((await read()).body.vehicles.length,1);
});

test('Free Korean sources have independent keys, quotas, rights, prices and expiry',async t=>{
 const {env,call,sql}=fixture();
 const {token}=(await call('/admin/login',{password:env.ADMIN_ACCESS_KEY})).body;
 const act=b=>call('/admin/action',b,token);
 const read=async query=>(await call('/vehicles?country=KR&'+query)).body;
 assert.equal((await act({action:'sync',source:'OnBid'})).status,409);
 env.ONBID_SERVICE_KEY='demo-onbid-key';
 env.XAPIKOREA_API_KEY='demo-xapi-key';
 let x=0,o=0;
 t.mock.method(globalThis,'fetch',async (input,init)=>{
  const u=new URL(input);
  if(u.hostname==='apis.data.go.kr'){
   o++;assert.equal(u.searchParams.get('serviceKey'),env.ONBID_SERVICE_KEY);
   const item={cltrMngNo:'2026-08',pbctCdtnNo:11,cltrBidEndDt:'20991231130000',lowstBidPrcIndctCont:'1,500,000 원',onbidCltrNm:'Kia K5',drvDstc:31000,thnlImgUrlAdr:'https://example.org/photo.jpg'};
   return Response.json({header:{resultCode:'00'},body:{items:{item:[item,{...item,cltrBidEndDt:'20141231120000',pbctCdtnNo:12}]}}})
  }
  assert.equal(u.hostname,'api.xapikorea.com');assert.equal(init.headers['X-API-Key'],env.XAPIKOREA_API_KEY);x++;
  if(u.pathname.includes('/cars/'))return Response.json({photos:['https://example.org/car.jpg','https://example.org/'+env.XAPIKOREA_API_KEY]});
  return Response.json({results:Array.from({length:7},(_,id)=>({source:'encar',id,manufacturer:'Hyundai',price_krw:3000000,mileage_km:50000}))})
 });
 for(const _ of [1,2]){const work=[];await worker.scheduled({scheduledTime:Date.parse('2026-01-01T07:00:00Z')},env,{waitUntil:p=>work.push(p)});await Promise.all(work)}
 assert.equal(x,4);assert.equal(o,1);
 const data=await read('');assert.equal(data.vehicles.length,1);
 assert.equal(data.vehicles[0].native_price,1500000);assert.equal(data.vehicles[0].native_bid,null);
 assert.equal(data.vehicles[0].auction_at,'2099-12-31T13:00:00+09:00');assert.deepEqual(data.vehicles[0].image_urls,[]);
 assert.equal((await read('source=XAPI')).published,false);
 const view=(await call('/admin/data',undefined,token)).body;
 assert.ok(view.settings);assert.ok(!JSON.stringify(view).includes('demo-xapi-key'));
 assert.equal((await act({action:'settings',settings:{...view.settings,krw:1500,xapiPublic:true}})).status,200);
 const cars=(await read('source=XAPI')).vehicles;assert.equal(cars.length,7);
 assert.equal(cars[0].reference_cents,200000);assert.equal(cars[0].kind,'listing');
 assert.deepEqual(cars[0].image_urls,['https://example.org/car.jpg']);
 assert.equal((await read('max=1500')).vehicles.length,1);
 assert.equal((await read('buy=1')).vehicles.length,0);
 assert.equal((await act({action:'vehicle',id:cars[0].id,hidden:true})).status,200);
 assert.equal((await read('source=XAPI')).vehicles.length,6);
 delete env.ONBID_SERVICE_KEY;assert.equal((await read('source=OnBid')).vehicles.length,0);
 sql.exec("UPDATE auction_feed SET refreshed_at='2021-01-01'");assert.equal((await read('')).vehicles.length,0);
});
