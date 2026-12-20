import {korea,officialKorea} from './korea.js';
export const baseSettings={krw:0,autobell:false,lotte:false,auctionwini:false,xapi:false,onbid:true,xapiPublic:false,onbidPublic:true,onbidPhotos:false,krPublic:false,krLand:0,krSea:0,krFee:0,fee:450,gate:174,broker:100,land:350,sea:850,other:100,customs:0,rate:7,copart:true,iaa:true, basic:0,premium:0,gold:0};
export const sources=['Copart','IAA',...korea];
export const plans=['basic','premium','gold'];
export const ports=['Tripoli','Misrata','Benghazi'];
export async function initManagement(db){
 await db.batch([
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_config (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_account_admin (user_id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'customer', status TEXT NOT NULL DEFAULT 'active')"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_hidden_lots (id TEXT PRIMARY KEY, hidden_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_admin_sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_admin_audit (id INTEGER PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_quotes (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, usd REAL NOT NULL, lyd REAL NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),
 db.prepare("CREATE TABLE IF NOT EXISTS jeebha_ledger (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, amount_cents INTEGER NOT NULL, description TEXT NOT NULL, entry_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
 ]);
}
export async function config(db){await initManagement(db);const row=await db.prepare('SELECT data FROM jeebha_config WHERE id=1').first();return {...baseSettings,...(row?JSON.parse(row.data):{})}}
export function sourceEnabled(s,settings){return sources.includes(s)&&(!korea.includes(s)||officialKorea.includes(s))&&settings[s.toLowerCase()]===true}
export async function hiddenLots(db){return new Set((await db.prepare('SELECT id FROM jeebha_hidden_lots').all()).results.map(x=>x.id))}
export async function pricing(db){const settings=await config(db);const [rates,fees]=await Promise.all([db.prepare('SELECT * FROM shipping_rates ORDER BY destination,origin LIMIT 500').all(),db.prepare('SELECT * FROM auction_fees ORDER BY source,min_cents LIMIT 500').all()]);return {settings,rates:rates.results,fees:fees.results,estimate:true}}

