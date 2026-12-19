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
