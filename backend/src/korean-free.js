// Fixed read-only endpoints. No customer requests, pagination or paid fallbacks.
const str=v=>typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,150):'';
const join=(...parts)=>parts.map(str).filter(Boolean).join(' ');
function number(v){
 const s=str(v).replace(/[,\s₩원]/g,'');
 return /^\d{1,13}$/.test(s)?Number(s):null
}
function closes(value){
 const s=str(value);
 if(/(Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s)))return s;
 const m=s.match(/^(\d{4})[-.]?(\d\d)[-.]?(\d\d)(?:[ T]?(\d\d):?(\d\d)(?::?(\d\d))?)?(?:\.\d+)?$/);
 if(!m)return null;
 const t=m[1]+'-'+m[2]+'-'+m[3]+'T'+(m[4]||'23')+':'+(m[5]||'59')+':'+(m[6]||(m[4]?'00':'59'))+'+09:00';
 return Number.isFinite(Date.parse(t))?t:null
}
function photos(list,key){
 return [...new Set((Array.isArray(list)?list:[]).flatMap(item=>{
  try{
   const u=new URL(typeof item==='string'?item:item.url);
   if(u.protocol!=='https:'||u.username||u.password||u.href.length>700||decodeURIComponent(u.href).includes(key)||/token|servicekey|api[_-]?key/i.test(u.href))return [];
   return [u.href]
  }catch{return []}
 }))].slice(0,5)
}
async function get(url,headers={}){
 const r=await fetch(url,{headers:{Accept:'application/json',...headers},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Object.assign(Error('provider'),{status:r.status});
 return r.json()
}
function base(source,lot,title,price,km){
 if(!/^[A-Za-z0-9_.-]{1,80}$/.test(lot)||!title)return null;
 return {source,lot,id:source+'-'+lot,title:title.slice(0,160),country:'KR',currency:'KRW',
  native_bid:null,native_price:number(price)||null,odometer:number(km),buy_now_cents:null,
  vin:'',damage:'',location:'',source_url:null,auction_at:null,image_urls:[]}
}
async function onbid(key,now){
 const u=new URL('https://apis.data.go.kr/B010003/OnbidCarListSrvc2/getCarCltrList2');
 u.search=new URLSearchParams({serviceKey:key.includes('%')?decodeURIComponent(key):key,pageNo:'1',numOfRows:'30',resultType:'json',
  prptDivCd:'0007,0010,0005,0004,0002,0003,0006,0008,0011,0013',pvctTrgtYn:'N',dspsMthodCd:'0001'});
 const data=await get(u),{header,body}=data.response??data;
 if(!body||!/^0+$/.test(str(header?.resultCode)))throw Error('onbid');
 if(str(body.totalCount)==='0')return [];
 const items=body.items?.item??body.items;
 if(!items)throw Error('shape');
 const rows=[];
 for(const v of (Array.isArray(items)?items:[items]).slice(0,30)){
  const end=closes(v.cltrBidEndDt);
  if(!end||Date.parse(end)<=Date.parse(now)||/취소|마감|종료|중지/.test(v.pbctStatNm))continue;
  const lot=str(v.cltrMngNo),condition=str(v.pbctCdtnNo);
  if(!lot||!condition)continue;
  const row=base('OnBid',lot+'_'+condition,str(v.onbidCltrNm)||join(v.yrmdl,v.cltrMkrNm,v.carMdlNm),v.lowstBidPrcIndctCont,v.drvDstc);
  if(row)rows.push({...row,lot,kind:'auction',auction_at:end,location:join(v.lctnSdnm,v.lctnSggnm),image_urls:photos([v.thnlImgUrlAdr],key)})
 }
 if(!rows.length&&Number(body.totalCount)>0&&!(Array.isArray(items)?items:[items]).some(i=>closes(i.cltrBidEndDt)))throw Error('shape');
 return rows
}
async function retail(key){
 const headers={'X-API-Key':key};
 const api='https://api.xapikorea.com/v1/';
 const data=await get(api+'search?source=all&limit=20&lang=en',headers);
 if(!Array.isArray(data.results))throw Error('shape');
 const rows=[];
 let details=0;
 for(const v of data.results.slice(0,20)){
  const id=str(v.id),market=str(v.source).toLowerCase().replace(/[^a-z0-9]/g,'');
  const name=({encar:'Encar',kcar:'K Car',kb:'KB ChaChaCha',kbchachacha:'KB ChaChaCha'})[market];
  if(!name||!/^\w[\w.-]{0,55}$/.test(id))continue;
  const row=base('XAPI',market+'_'+id,join(v.year,v.manufacturer||v.brand,v.model,v.trim)||str(v.title),v.price_krw,v.mileage_km);
  if(!row)continue;
  let images=photos([v.thumbnail_url,v.image_url,...(Array.isArray(v.photos)?v.photos:[])],key);
  // One search plus at most three detail reads per UTC day (124/month).
  if(!images.length&&details<3&&market==='encar'&&/^\d+$/.test(id)){
   details++;
   try{const d=await get(api+'cars/'+id+'?source=encar&lang=en',headers);images=photos((d.data??d).photos,key)}
   catch{details=3}
  }
  rows.push({...row,lot:id,kind:'listing',marketplace:name,location:str(v.region),image_urls:images})
 }
 if(data.results.length&&!rows.length)throw Error('shape');
 return rows
}
export async function freeRows(source,key,now){
 const rows=await (source==='OnBid'?onbid(key,now):retail(key));
 return rows.filter(r=>!JSON.stringify(r).includes(key))
}
