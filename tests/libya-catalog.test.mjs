import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const catalog=JSON.parse(read('libya-catalog.json'));
test('local import catalog contains unique arrivals with original links and LYD prices',()=>{
 assert.ok(catalog.vehicles.length>0);
 assert.equal(new Set(catalog.vehicles.map(v=>v.id)).size,catalog.vehicles.length);
 for(const v of catalog.vehicles){
  assert.equal(v.status,'reported_arrived');assert.ok(v.yard_ar&&v.city_ar&&v.seller_ar&&v.checked_at);
  assert.ok(v.price_lyd===null||Number.isFinite(v.price_lyd)&&v.price_lyd>=0);
  assert.equal(new URL(v.source_url).protocol,'https:');assert.equal(new URL(v.photo_url).protocol,'https:');
 }
 assert.ok(catalog.sources.some(s=>s.name_ar.includes('القوافل')));
 assert.ok(read('index.html').includes("location.href='./libya.html'"));
});
test('catalog UI renders, filters, sorts, refreshes and changes language',async()=>{
 class Element {
  constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.dataset={};this.listeners={};this.textContent='';}
  append(...items){this.children.push(...items)}
  prepend(...items){this.children.unshift(...items)}
  replaceChildren(...items){this.children=items}
  addEventListener(type,fn){this.listeners[type]=fn}
  remove(){}
 }
 class Option extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value}}
 const ids=Object.fromEntries(['place','q','max','sort','lang','notice','resultCount','refresh','results','sources'].map(a=>[a,new Element()]));
 ids.sort.value='new';
 const document={documentElement:{},getElementById:id=>ids[id],createElement:tag=>new Element(tag),querySelectorAll:()=>[]};
 const context=vm.createContext({document,Option,URL,localStorage:{getItem:()=>null,setItem(){}},fetch:async()=>({ok:true,json:async()=>catalog}),console});
 vm.runInContext(read('libya.js'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(ids.results.children.length,catalog.vehicles.length);
 assert.equal(ids.sources.children.length,catalog.sources.length);
 ids.max.value='23000';ids.max.listeners.input();assert.equal(ids.results.children.length,2);
 ids.max.value='';ids.q.value='BMW';ids.q.listeners.input();assert.equal(ids.results.children.length,1);
 ids.q.value='';ids.sort.value='low';ids.sort.listeners.input();
 assert.ok(ids.results.children[0].children[1].children[1].textContent.includes('2004'));
 ids.lang.listeners.click();assert.equal(document.documentElement.dir,'ltr');
 assert.ok(ids.results.children[0].children[1].children[1].textContent.includes('Samsung'));
 await ids.refresh.listeners.click();assert.equal(ids.results.children.length,catalog.vehicles.length);
});
