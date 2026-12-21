import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {fetchDemo,syncDemoProbe,probeStatus} from '../src/auctionsapi.mjs';
const secret='fixture-secret-not-real';
const listing=(id,price,more={})=>({external:{id,domain:{id:55613},url:'https://fem.encar.com/cars/detail/'+id},archived:false,is_auction:false,is_leasing:false,price:{price,currency:{name:'krw'}},images:[{downloaded:'https://img2.auctionsapi.com/example.webp'},{preview:'https://example.org/other.jpg'}],updated_at:'2026-12-21T09:20:00Z',...more});
const data={data:[{brand:{name:'Kia'},model:{name:'K5'},year:2022,listings:[listing('1',1500000),listing('2',1000000),listing('3',900000,{is_auction:true,current_bid:{price:100000,currency:{name:'krw'}}}),listing('4',1200000,{archived:true}),listing('5',1,{external:{id:'5',domain:{id:999}}}),listing('6',1,{is_leasing:true})]}]};
test('documented search request, exact KRW fields, authorized domains, images and auction types',async()=>{
 const out=await fetchDemo(secret,async(url,options)=>{assert.equal(url.origin,'https://api.auctionsapi.com');assert.equal(url.pathname,'/search');assert.equal(url.searchParams.get('api_key'),secret);assert.equal(url.searchParams.get('perPage'),'5');assert.equal(url.searchParams.getAll('domains[]').length,6);assert.equal(options.redirect,'manual');return Response.json(data)});
 assert.equal(out.status,'ok');assert.equal(out.rows.length,3);assert.equal(out.rows[0].price_krw,1500000);assert.equal(out.rows[0].image_urls.length,2);assert.equal(out.rows[0].buy_now,true);assert.equal(out.rows[2].buy_now,false);assert.equal(out.rows[2].bid_krw,100000);assert(!JSON.stringify(out).includes(secret));
});
test('invalid schema, HTML, rate limit and transport errors are not success',async()=>{
 for(const [response,status] of [[Response.json({cars:[] }),'invalid_schema'],[new Response('<html>demo</html>'),'non_json_response'],[new Response(secret,{status:429}),'provider_error'],[new Response('x'.repeat(4*1024*1024+1)),'response_too_large']]){const result=await fetchDemo(secret,async()=>response);assert.equal(result.status,status);assert(!JSON.stringify(result).includes(secret))}
 assert.deepEqual(await fetchDemo(secret,async()=>{throw Error(secret)}),{status:'connection_error',stage:'request',error_type:'Error'});
});
test('private D1 persistence, daily request guard, local filters and expiry gate',async t=>{
 const sql=new DatabaseSync(':memory:');const DB={prepare(q){let params=[];return {bind(...args){params=args;return this},async run(){return {meta:{changes:Number(sql.prepare(q).run(...params).changes)}}},async first(){return sql.prepare(q).get(...params)||null}}}};
 const env={DB};let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json(data)});
 assert.equal((await syncDemoProbe(env)).status,'key_required');assert.equal(requests,0);env.AUCTIONS_API_KEY=secret;env.AUCTIONS_API_DEMO_EXPIRES='2099-01-01T00:00:00Z';
 assert.equal((await syncDemoProbe(env,{scheduled:true})).status,'automatic_disabled');
 env.AUCTIONS_API_DEMO_SYNC='1';
 assert.equal((await syncDemoProbe(env,{scheduled:true})).status,'ok');await syncDemoProbe(env);assert.equal(requests,1);
 const view=await probeStatus(env,new URLSearchParams('buy=1&max_krw=1500000&sort=price_asc'));assert.equal(view.matched,2);assert.equal(view.vehicles[0].price_krw,1000000);assert.equal(view.with_images,3);assert.equal(view.with_prices,3);assert(!JSON.stringify(view).includes(secret));
 env.AUCTIONS_API_DEMO_EXPIRES='2020-01-01T00:00:00Z';assert.equal((await syncDemoProbe(env)).status,'demo_expired');assert.equal((await syncDemoProbe(env,{scheduled:true})).status,'automatic_disabled');assert.equal(requests,1);sql.close();
});

