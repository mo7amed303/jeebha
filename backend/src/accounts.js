import {initManagement} from './management.js';
// Account API. Passwords are salted PBKDF2 hashes; session tokens are stored hashed.
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function hash(p,s){const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(s),iterations:100000,hash:'SHA-256'},k,256))}
export async function init(db){await db.batch([
db.prepare("CREATE TABLE IF NOT EXISTS jeebha_accounts (id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL,requested_plan TEXT NOT NULL DEFAULT 'basic',active_plan TEXT NOT NULL DEFAULT 'basic',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
db.prepare("CREATE TABLE IF NOT EXISTS jeebha_sessions (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL)"),
db.prepare("CREATE INDEX IF NOT EXISTS jeebha_session_user ON jeebha_sessions(user_id)"),
db.prepare("CREATE TABLE IF NOT EXISTS jeebha_auth_limits (bucket TEXT PRIMARY KEY,window INTEGER NOT NULL,hits INTEGER NOT NULL)")
])}
export async function limited(db,key,max){const win=Math.floor(Date.now()/900000);const r=await db.prepare("INSERT INTO jeebha_auth_limits(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END,window=excluded.window RETURNING hits").bind(key,win).first();return r.hits>max}
async function session(req,db){const t=(req.headers.get('Authorization')||'').match(/^Bearer ([a-f0-9]{64})$/);if(!t)return null;return db.prepare('SELECT a.id,a.email,a.requested_plan,a.active_plan FROM jeebha_sessions s JOIN jeebha_accounts a ON a.id=s.user_id LEFT JOIN jeebha_account_admin m ON a.id=m.user_id WHERE s.token_hash=? AND s.expires>? AND COALESCE(m.status,\'active\')<>\'suspended\'').bind(await digest(t[1]),Date.now()).first()}
async function issue(db,user){const token=random();await db.batch([db.prepare('DELETE FROM jeebha_sessions WHERE expires<=?').bind(Date.now()),db.prepare('INSERT INTO jeebha_sessions(token_hash,user_id,expires) VALUES(?,?,?)').bind(await digest(token),user.id,Date.now()+7*86400000)]);return {token,user}}
const plans=['basic','premium','gold'];
export async function accountRoute(req,env,path,json){const db=env.DB;await init(db);await initManagement(db);const method=req.method;
if(path==='/account/me'&&method==='GET'){const user=await session(req,db);return user?json({user}):json({error:'Sign in required'},401)}
if(method!=='POST')return json({error:'Method not allowed'},405);
if(Number(req.headers.get('Content-Length')||0)>8192)return json({error:'Request too large'},413);
const raw=await req.text();if(raw.length>8192)return json({error:'Request too large'},413);let body;try{body=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}if(!body||typeof body!=='object')return json({error:'Invalid request'},400);
if(path==='/account/register'||path==='/account/login'){
const email=String(body.email||'').trim().toLowerCase(),p=body.password;
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof p!=='string'||p.length<10||p.length>128)return json({error:'Valid email and password (10–128 characters) required'},400);
const ip=req.headers.get('CF-Connecting-IP')||'unknown';
if(await limited(db,'ip:'+await digest(ip),20)||await limited(db,'email:'+await digest(email),8))return json({error:'Too many attempts; try again later'},429);
if(path==='/account/register'){const salt=random(),id=crypto.randomUUID(),requested_plan=plans.includes(body.plan)?body.plan:'basic';const h=await hash(p,salt);const r=await db.prepare('INSERT OR IGNORE INTO jeebha_accounts(id,email,salt,password_hash,requested_plan) VALUES(?,?,?,?,?)').bind(id,email,salt,h,requested_plan).run();if(!r.meta.changes)return json({error:'Unable to register; try signing in'},409);return json(await issue(db,{id,email,requested_plan,active_plan:'basic'}),201)}
const a=await db.prepare('SELECT a.*,COALESCE(m.status,\'active\') status FROM jeebha_accounts a LEFT JOIN jeebha_account_admin m ON a.id=m.user_id WHERE a.email=?').bind(email).first();const h=await hash(p,a?.salt||'dummy-salt');let diff=0;const target=a?.password_hash||'0'.repeat(64);for(let i=0;i<64;i++)diff|=h.charCodeAt(i)^target.charCodeAt(i);if(!a||diff||a.status==='suspended')return json({error:'Invalid email or password'},401);return json(await issue(db,{id:a.id,email:a.email,requested_plan:a.requested_plan,active_plan:a.active_plan}))}
const user=await session(req,db);if(!user)return json({error:'Sign in required'},401);
if(path==='/account/logout'){await db.prepare('DELETE FROM jeebha_sessions WHERE token_hash=?').bind(await digest(req.headers.get('Authorization').slice(7))).run();return json({ok:true})}
if(path==='/account/plan'){if(!plans.includes(body.plan))return json({error:'Invalid plan'},400);await db.prepare('UPDATE jeebha_accounts SET requested_plan=? WHERE id=?').bind(body.plan,user.id).run();return json({user:{...user,requested_plan:body.plan},note:'Paid plans are requests only; billing not enabled'})}
if(path==='/account/calculate'){if(body.customs===undefined)body.customs=0;const keys=['price','fee','gate','broker','land','sea','other','customs','rate'];if(keys.some(k=>typeof body[k]!=='number'||!Number.isFinite(body[k])||body[k]<0||body[k]>1e8))return json({error:'Invalid amounts'},400);if(body.rate<=0)return json({error:'Invalid exchange rate'},400);const usd=Math.round(keys.slice(0,-1).reduce((n,k)=>n+body[k],0)*100)/100;const lyd=Math.round(usd*body.rate*100)/100;await db.prepare('INSERT INTO jeebha_quotes(user_id,usd,lyd) VALUES(?,?,?)').bind(user.id,usd,lyd).run();return json({usd,lyd,estimate:true})}
return json({error:'Not found'},404)}

