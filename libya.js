'use strict';
const $=id=>document.getElementById(id);
let en=false;
try{en=localStorage.getItem('jeebha-language')==='en'}catch{}
let catalog=null,loading=false,error=false,requestId=0,page=0;
const PAGE_SIZE=24;
const tr=(ar,eng)=>en?eng:ar;
const field=(row,key)=>row[key+(en?'_en':'_ar')];
const num=n=>Number(n).toLocaleString(en?'en-US':'ar-LY',{maximumFractionDigits:0});
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function https(value){try{const u=new URL(value);return u.protocol==='https:'&&u.username===''&&u.password===''?u.href:null}catch{return null}}
function link(url,label,cls){const a=el('a',cls,label),safe=https(url);if(safe){a.href=safe;a.target='_blank';a.rel='noopener noreferrer'}return a}
function old(row){return Date.now()-Date.parse(row.checked_at+'T00:00:00Z')>14*86400000}
function placeKey(r){return [r.city_ar,r.yard_ar].filter(Boolean).join(' / ')}
function valid(row){return row&&['reported_arrived','for_sale'].includes(row.status)&&row.id&&row.title_ar&&row.title_en&&row.city_ar&&(row.status!=='reported_arrived'||row.yard_ar)&&row.checked_at&&Number.isFinite(Date.parse(row.checked_at))&&https(row.source_url)&&(row.price_lyd===null||(typeof row.price_lyd==='number'&&Number.isFinite(row.price_lyd)&&row.price_lyd>=0))}
function rows(){return [...new Map((catalog?.vehicles||[]).filter(valid).map(r=>[r.id,r])).values()]}
function places(){const value=$('place').value;const opts=new Map(rows().map(r=>[placeKey(r),[field(r,'city'),field(r,'yard')].filter(Boolean).join(' · ')]));$('place').replaceChildren(new Option(tr('كل المدن والحظائر','All cities and yards'),''),...Array.from(opts,([key,label])=>new Option(label,key)));if(opts.has(value))$('place').value=value}
function sourceOptions(){const value=$('sourceFilter').value,opts=[...new Set(rows().map(r=>r.source).filter(Boolean))];$('sourceFilter').replaceChildren(new Option(tr('كل المصادر','All sources'),''),...opts.map(x=>new Option(x,x)));if(opts.includes(value))$('sourceFilter').value=value}
const cityAr={tripoli:'طرابلس',benghazi:'بنغازي',misrata:'مصراتة',zawiya:'الزاوية'};
function externalLinks(){const city=$('marketCity').value,validCity=Object.hasOwn(cityAr,city),part=en?(validCity?city+'/':'')+'cars/cars-for-sale':(validCity?encodeURIComponent(cityAr[city])+'/':'')+encodeURIComponent('سيارات-و-مركبات')+'/'+encodeURIComponent('سيارات-للبيع');const url=new URL('https://ly.opensooq.com/'+(en?'en':'ar')+'/'+part),q=$('marketQuery').value.trim().slice(0,100);if(q)url.searchParams.set('term',q);$('openSooqLink').href=url.href;$('openSooqLink').textContent=q?tr('البحث عن السيارة في السوق المفتوح ↗','Search OpenSooq cars ↗'):tr('عرض سيارات السوق المفتوح ↗','Browse OpenSooq cars ↗');}
function card(r){
 const a=el('article','card'),p=el('div','photo'),img=el('img');img.alt=[field(r,'title'),r.year].filter(Boolean).join(' ');img.loading='lazy';img.referrerPolicy='no-referrer';const url=https(r.photo_url);
 if(url){img.src=url;p.append(img);img.addEventListener('error',()=>{img.remove();p.prepend(el('span','',tr('الصورة في الإعلان الأصلي','Photo in original listing')))}, {once:true})}else p.append(el('span','',tr('الصورة في الإعلان الأصلي','Photo in original listing')));
 p.append(link(r.source_url,tr('المصدر ↗','Source ↗')));a.append(p);
 const body=el('div','body');body.append(el('span','tag'+(old(r)?' old':''),old(r)?tr('إعلان قديم — تحقق من التوفر','Older ad — check availability'):(r.status==='reported_arrived'?tr('وصلت حسب الإعلان','Arrived per listing'):tr('معروضة للبيع','Listed for sale'))));
 body.append(el('h3','',[field(r,'title'),r.year].filter(Boolean).join(' ')),el('p','meta',[field(r,'city'),field(r,'yard')].filter(Boolean).join(' · ')),el('p','meta',field(r,'seller')||r.source));
 body.append(el('div','price',r.price_lyd===null?tr('السعر عند التواصل','Ask for price'):num(r.price_lyd)+' '+tr('د.ل','LYD')));
 const spec=el('div','specs');if(r.origin==='KR')spec.append(el('span','',tr('🇰🇷 وارد كوريا','🇰🇷 Korea import')));else if(r.origin==='US')spec.append(el('span','',tr('🇺🇸 وارد أمريكا','🇺🇸 US import')));if(r.mileage_km!=null)spec.append(el('span','',num(r.mileage_km)+' '+tr('كم','km')));if(r.engine_l)spec.append(el('span','',r.engine_l+' L'));if(field(r,'color'))spec.append(el('span','',field(r,'color')));body.append(spec);
 body.append(el('p','source-link',r.source+' · '+tr('رصد','Reviewed')+' '+r.checked_at));body.append(link(r.source_url,tr('عرض الإعلان والتواصل ↗','View listing & contact ↗'),'open'));a.append(body);return a
}
function render(){
 const result=$('results'),source=$('sources');const q=$('q').value.trim().toLocaleLowerCase(),max=$('max').value.trim(),location=$('place').value,selectedSource=$('sourceFilter').value;
 const list=rows().filter(r=>(!selectedSource||r.source===selectedSource)&&(!location||placeKey(r)===location)&&(!max||r.price_lyd!==null&&r.price_lyd<=Number(max))&&(!q||[r.title_ar,r.title_en,r.year,r.city_ar,r.city_en,r.yard_ar,r.yard_en,r.seller_ar,r.seller_en].join(' ').toLocaleLowerCase().includes(q)));
 const sort=$('sort').value;if(sort==='low')list.sort((a,b)=>(a.price_lyd??Infinity)-(b.price_lyd??Infinity));else if(sort==='high')list.sort((a,b)=>(b.price_lyd??-Infinity)-(a.price_lyd??-Infinity));else list.sort((a,b)=>b.checked_at.localeCompare(a.checked_at));
 $('resultCount').textContent=loading?tr('جارٍ تحميل القائمة…','Loading catalog…'):num(list.length)+' '+tr('إعلان','listings');
 $('notice').textContent=error?tr('تعذر تحديث القائمة. افتح المصدر للتأكد من الإعلان.','Could not reload catalog. Check the original source.'):tr('هذه إعلانات مرصودة وليست مخزوناً مؤكداً لحظياً. آخر مراجعة للمصادر: ','These are reviewed listings, not real-time confirmed stock. Last source review: ')+(catalog?.reviewed_at||'—')+tr(' · لا تشمل القائمة كل إعلانات الأسواق الخارجية؛ افتح المصدر للاطلاع على المخزون الكامل.',' · The catalog does not include every external ad; open the source for its full inventory.');
 const pageCount=Math.max(1,Math.ceil(list.length/PAGE_SIZE));page=Math.min(page,pageCount-1);$('pagination').hidden=pageCount<2;$('pageNumber').textContent=num(page+1)+' / '+num(pageCount);$('previousPage').disabled=page===0;$('nextPage').disabled=page===pageCount-1;result.replaceChildren(...list.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(card));if(!list.length)result.append(el('p','empty',loading?tr('جارٍ تحميل الإعلانات…','Loading listings…'):tr('لا توجد إعلانات مطابقة. جرّب تغيير الفلاتر.','No matching listings. Change your filters.')));
 source.replaceChildren(...(catalog?.sources||[]).filter(s=>https(s.url)).map(s=>{const d=el('article','source');d.append(el('strong','',field(s,'name')),el('small','',field(s,'place')),el('small','',field(s,'note')),link(s.url,tr('صفحة المصدر ↗','Source page ↗')));return d}))
}
function language(){
 document.documentElement.lang=en?'en':'ar';document.documentElement.dir=en?'ltr':'rtl';document.querySelectorAll('[data-ar][data-en]').forEach(e=>e.textContent=en?e.dataset.en:e.dataset.ar);$('lang').textContent=en?'العربية':'EN';$('q').placeholder=tr('مثال: كيا أو BMW','e.g. Kia or BMW');$('marketQuery').placeholder=tr('تويوتا، كيا، BMW','Toyota, Kia, BMW');places();sourceOptions();externalLinks();render()
}
async function load(){const id=++requestId;loading=true;error=false;render();try{const response=await fetch('./libya-catalog.json',{cache:'no-store'});if(!response.ok)throw Error('Catalog unavailable');const data=await response.json();if(!Array.isArray(data.vehicles)||!Array.isArray(data.sources))throw Error('Invalid catalog');if(id!==requestId)return;catalog=data;places();sourceOptions()}catch{if(id===requestId)error=true}finally{if(id===requestId){loading=false;render()}}}
$('lang').addEventListener('click',()=>{en=!en;try{localStorage.setItem('jeebha-language',en?'en':'ar')}catch{}language()});
for(const id of ['q','place','max','sort','sourceFilter'])$(id).addEventListener('input',()=>{page=0;render()});
for(const id of ['marketCity','marketQuery'])$(id).addEventListener('input',externalLinks);
$('previousPage').addEventListener('click',()=>{page=Math.max(0,page-1);render();$('results').scrollIntoView({block:'start'})});
$('nextPage').addEventListener('click',()=>{page++;render();$('results').scrollIntoView({block:'start'})});
$('refresh').addEventListener('click',load);
language();load();
