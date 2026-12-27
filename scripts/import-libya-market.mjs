/**
 * Replace one provider's catalog with a complete, authorized JSON snapshot.
 * This does not access websites, scrape, or validate a commercial license.
 * Run only when the provider / relevant rights holder has authorized republication.
 */
import {readFile,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const names={opensooq:'OpenSooq',marketplace:'Facebook Marketplace'};
function cleanString(x,n,required=true){
 if(x==null&&!required)return '';
 if(typeof x!=='string'||x.trim().length>n||(required&&!x.trim()))throw Error('Invalid text field');
 return x.trim();
}
function safeUrl(value,source,photo=false){
 if(photo&&!value)return '';
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('HTTPS URL required');
 if(!photo){
  const h=u.hostname.toLowerCase();
  const domain=source==='opensooq'?'opensooq.com':'facebook.com';
  if(h!==domain&&!h.endsWith('.'+domain))throw Error('Original listing link must be from the selected source');
 }
 return u.href;
}
function integer(x,min,max,name,nullable=true){
 if(x==null&&nullable)return null;
 if(!Number.isSafeInteger(x)||x<min||x>max)throw Error('Invalid '+name);
 return x;
}
export function mergeSnapshot(catalog,source,snapshot,reviewedAt){
 if(!Object.hasOwn(names,source)||!Array.isArray(snapshot)||!Array.isArray(catalog.vehicles)||!Array.isArray(catalog.sources))throw Error('Invalid source or data format');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(reviewedAt)||!Number.isFinite(Date.parse(reviewedAt))||new Date(reviewedAt).toISOString().slice(0,10)!==reviewedAt)throw Error('Invalid review date');
 const ids=new Set();const sourceName=names[source];
 const listings=snapshot.map(r=>{
  if(!r||typeof r!=='object'||Array.isArray(r)||r.country!=='LY'||r.status!=='for_sale')throw Error('Only active Libya listings are supported');
  const id=cleanString(r.id,120);if(!/^[A-Za-z0-9_.-]+$/.test(id)||ids.has(id))throw Error('Invalid or duplicate provider ID');ids.add(id);
  const price=r.price_lyd??null;if(price!==null&&(typeof price!=='number'||!Number.isFinite(price)||price<0))throw Error('Price must be numeric LYD or null');
  return {id:source+'-'+id,title_ar:cleanString(r.title_ar,200),title_en:cleanString(r.title_en,200),year:integer(r.year,1900,2100,'year'),price_lyd:price,mileage_km:integer(r.mileage_km,0,10000000,'mileage'),engine_l:cleanString(r.engine_l,30,false),color_ar:cleanString(r.color_ar,50,false),color_en:cleanString(r.color_en,50,false),origin:cleanString(r.origin,15,false),city_ar:cleanString(r.city_ar,100),city_en:cleanString(r.city_en,100),yard_ar:cleanString(r.yard_ar,100,false),yard_en:cleanString(r.yard_en,100,false),seller_ar:cleanString(r.seller_ar,140,false),seller_en:cleanString(r.seller_en,140,false),status:'for_sale',checked_at:reviewedAt,source:sourceName,source_url:safeUrl(r.source_url,source),photo_url:safeUrl(r.photo_url,source,true)}
 });
 return {...catalog,reviewed_at:reviewedAt,vehicles:[...catalog.vehicles.filter(v=>v.source!==sourceName),...listings]};
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
 const [source,input,date,flag]=process.argv.slice(2);
 if(!source||!input||!date||flag!=='--authorized'){console.error('Usage: node scripts/import-libya-market.mjs opensooq|marketplace authorized-snapshot.json YYYY-MM-DD --authorized');process.exitCode=1}
 else{
  const file=new URL('../libya-catalog.json',import.meta.url),tmp=new URL('../libya-catalog.tmp.json',import.meta.url);
  const old=JSON.parse(await readFile(file,'utf8')),snapshot=JSON.parse(await readFile(input,'utf8'));
  const next=mergeSnapshot(old,source,snapshot,date);
  await writeFile(tmp,JSON.stringify(next,null,2)+'\n');await rename(tmp,file);
  console.log('Imported '+snapshot.length+' active '+source+' listings; retained other sources.');
 }
}
