import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {inspectCatalog,syncDemoProbe,probeStatus} from '../src/auctionsapi.mjs';
const secret='fixture-secret-not-real';
test('catalog probe uses only the demo endpoint and returns schema, never raw values',async()=>{
 const out=await inspectCatalog(secret,async(url,options)=>{assert.equal(url.origin,'https://api.auctionsapi.com');assert.equal(url.pathname,'/catalog');assert.equal(url.searchParams.get('key'),secret);assert.equal(options.redirect,'error');return Response.json({api_key:secret,cars:[{id:1,title:'Sample',price:1000,images:['https://example.org/car.jpg'],secret:secret}]})});
 assert.equal(out.status,'schema_review_required');assert.deepEqual(out.arrays,[{name:'cars',count:1,fields:['id','title','price','images']}]);assert(!JSON.stringify(out).includes(secret));assert(!JSON.stringify(out).includes('Sample'));
});
test('non-JSON, rate limit, oversize and transport errors are not successes',async()=>{
 for(const [response,status] of [[new Response('<html>demo</html>'),'non_json_response'],[new Response(secret,{status:429}),'provider_error'],[new Response('x'.repeat(1024*1024+1)),'response_too_large']]){const result=await inspectCatalog(secret,async()=>response);assert.equal(result.status,status);assert(!JSON.stringify(result).includes(secret))}
 assert.deepEqual(await inspectCatalog(secret,async()=>{throw Error(secret)}),{status:'connection_error'});
});
test('D1-style persistence and daily guard; no calls without key',async t=>{
 const sql=new DatabaseSync(':memory:');const DB={prepare(q){let params=[];return {bind(...args){params=args;return this},async run(){return {meta:{changes:Number(sql.prepare(q).run(...params).changes)}}},async first(){return sql.prepare(q).get(...params)||null}}}};
 const env={DB};let requests=0;t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({cars:[{id:1}]})});
 assert.equal((await syncDemoProbe(env)).status,'key_required');assert.equal(requests,0);env.AUCTIONS_API_KEY=secret;
 assert.equal((await syncDemoProbe(env)).status,'schema_review_required');await syncDemoProbe(env);assert.equal(requests,1);assert.equal((await probeStatus(env)).automatic,false);assert(!JSON.stringify(await probeStatus(env)).includes(secret));sql.close();
});
