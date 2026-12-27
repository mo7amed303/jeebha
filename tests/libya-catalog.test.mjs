import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {mergeSnapshot} from '../scripts/import-libya-market.mjs';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const catalog=JSON.parse(read('libya-catalog.json'));
test('local import catalog contains unique arrivals with original links and LYD prices',()=>{
 assert.ok(catalog.vehicles.length>0);
 assert.equal(new Set(catalog.vehicles.map(v=>v.id)).size,catalog.vehicles.length);
 for(const v of catalog.vehicles){
  assert.ok(['reported_arrived','for_sale'].includes(v.status));assert.ok(v.city_ar&&v.checked_at);if(v.status==='reported_arrived')assert.ok(v.yard_ar&&v.seller_ar);
  assert.ok(v.price_lyd===null||Number.isFinite(v.price_lyd)&&v.price_lyd>=0);
  assert.equal(new URL(v.source_url).protocol,'https:');if(v.photo_url)assert.equal(new URL(v.photo_url).protocol,'https:');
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
  scrollIntoView(){}
 }
 class Option extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value}}
 const ids=Object.fromEntries(['place','q','max','sort','lang','notice','resultCount','refresh','results','sources','marketCity','marketQuery','openSooqLink','sourceFilter','pagination','pageNumber','previousPage','nextPage'].map(a=>[a,new Element()]));
 ids.sort.value='new';
 const document={documentElement:{},getElementById:id=>ids[id],createElement:tag=>new Element(tag),querySelectorAll:()=>[]};
 const context=vm.createContext({document,Option,URL,localStorage:{getItem:()=>null,setItem(){}},fetch:async()=>({ok:true,json:async()=>catalog}),console});
 vm.runInContext(read('libya.js'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(ids.results.children.length,catalog.vehicles.length);
 assert.equal(ids.sources.children.length,catalog.sources.length);
 assert.equal(new URL(ids.openSooqLink.href).hostname,'ly.opensooq.com');
 ids.marketCity.value='tripoli';ids.marketQuery.value='BMW';ids.marketQuery.listeners.input();
 assert.ok(decodeURIComponent(new URL(ids.openSooqLink.href).pathname).includes('طرابلس'));
 assert.equal(new URL(ids.openSooqLink.href).searchParams.get('term'),'BMW');
 ids.max.value='23000';ids.max.listeners.input();assert.equal(ids.results.children.length,2);
 ids.max.value='';ids.q.value='BMW';ids.q.listeners.input();assert.equal(ids.results.children.length,1);
 ids.q.value='';ids.sort.value='low';ids.sort.listeners.input();
 assert.ok(ids.results.children[0].children[1].children[1].textContent.includes('2004'));
 ids.lang.listeners.click();assert.equal(document.documentElement.dir,'ltr');
 assert.ok(ids.results.children[0].children[1].children[1].textContent.includes('Samsung'));
 assert.ok(new URL(ids.openSooqLink.href).pathname.includes('/en/tripoli/'));
 await ids.refresh.listeners.click();assert.equal(ids.results.children.length,catalog.vehicles.length);
});

test('authorized snapshot importer replaces only its provider and rejects invalid data',()=>{
 const record={id:'test-123',country:'LY',status:'for_sale',title_ar:'سيارة اختبار',title_en:'Test car',year:2015,price_lyd:20000,city_ar:'طرابلس',city_en:'Tripoli',source_url:'https://ly.opensooq.com/en/cars/cars-for-sale/test-123'};
 const next=mergeSnapshot(catalog,'opensooq',[record],'2026-12-27');
 assert.equal(next.vehicles.length,catalog.vehicles.length+1);
 assert.equal(next.vehicles.at(-1).status,'for_sale');
 assert.equal(next.vehicles.at(-1).price_lyd,20000);
 const cleared=mergeSnapshot(next,'opensooq',[],'2026-12-27');
 assert.equal(cleared.vehicles.length,catalog.vehicles.length);
 assert.throws(()=>mergeSnapshot(catalog,'opensooq',[record,record],'2026-12-27'),/duplicate/);
 assert.throws(()=>mergeSnapshot(catalog,'opensooq',[{...record,country:'US'}],'2026-12-27'),/Libya/);
 assert.throws(()=>mergeSnapshot(catalog,'opensooq',[{...record,source_url:'https://example.org/ad'}],'2026-12-27'),/selected source/);
});
