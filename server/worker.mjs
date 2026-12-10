const ORIGIN = 'https://smirnovaden-tech.github.io';
const enc = new TextEncoder();
const empty = { nodes: [], links: [] };
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const digest = async v => hex(await crypto.subtle.digest('SHA-256', enc.encode(v)));
async function verifier(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256));
}
function equal(a, b) {
  if (typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function boundedJSON(request, max) {
  const read = request.body?.getReader();
  if (!read) throw new Error('empty');
  const chunks = [];
  let length = 0;
  for (;;) {
    const {value, done} = await read.read();
    if (done) break;
    length += value.length;
    if (length > max) { await read.cancel(); throw new Error('size'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let p = 0;
  for (const chunk of chunks) { bytes.set(chunk, p); p += chunk.length; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
function clean(v) {
  if (!v || !Array.isArray(v.nodes) || !Array.isArray(v.links) || v.nodes.length > 100 || v.links.length > 300) throw new Error('diagram');
  const ids = new Set(), edges = new Set(), pairs = new Set();
  const validID = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(s);
  const nodes = v.nodes.map(n => {
    if (!n || !validID(n.id) || ids.has(n.id) || typeof n.text !== 'string' || !n.text.trim() || n.text.length > 160 || !Number.isFinite(n.x) || !Number.isFinite(n.y) || n.x < 8 || n.x > 11824 || n.y < 8 || n.y > 8904 || !Number.isInteger(n.c) || n.c < 0 || n.c > 4) throw new Error('node');
    ids.add(n.id);
    return { id:n.id, text:n.text, x:n.x, y:n.y, c:n.c };
  });
  const links = v.links.map(l => {
    if (!l || !validID(l.id) || edges.has(l.id) || !ids.has(l.a) || !ids.has(l.b) || l.a===l.b || pairs.has(l.a+'/'+l.b)) throw new Error('edge');
    edges.add(l.id);pairs.add(l.a+'/'+l.b);
    return { id:l.id, a:l.a, b:l.b };
  });
  return {nodes,links};
}
async function tryRate(db, ip, kind, now) {
  const width = 15 * 60 * 1000, idx = Math.floor(now/width);
  const keys = [kind+':'+idx+':'+await digest(ip),kind+':'+idx];
  const queries = keys.map(k=>db.prepare('INSERT INTO attempts(bucket,hits,expires_ms) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<200 RETURNING hits').bind(k,(idx+1)*width));
  const result = await db.batch(queries);
  const [ipHits, globalHits] = result.map(x=>x.results?.[0]?.hits ?? Infinity);
  return ipHits<=10 && globalHits<=160;
}
export default {
 async fetch(request, env, ctx) {
  const origin=request.headers.get('Origin');
  const headers = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', Vary:'Origin' };
  if (origin===ORIGIN) headers['Access-Control-Allow-Origin']=ORIGIN;
  const reply=(status, data, extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
  const path=new URL(request.url).pathname, method=request.method, db=env.DB;
  try {
   if (method==='OPTIONS') {
    if (origin!==ORIGIN) return new Response(null,{status:403,headers});
    return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600'}});
   }
   if (path==='/board' && method==='GET') {
    const row=await db.prepare('SELECT rev,payload FROM published WHERE id=1').first();
    return reply(200,{revision:row?.rev??0,diagram:row?JSON.parse(row.payload):empty});
   }
   if (origin!==ORIGIN) return reply(403,{error:'origin'});
   const now=Date.now();
   if ((path==='/login'||path==='/setup') && method==='POST') {
    let v;
    try{v=await boundedJSON(request,4096);}catch{return reply(400,{error:'input'});}
    if (typeof v?.password!=='string'||v.password.length<12||v.password.length>128) return reply(400,{error:'input'});
    if (path==='/setup' && (typeof v.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(v.token))) return reply(403,{error:'setup'});
    if (!(await tryRate(db,request.headers.get('CF-Connecting-IP')??'unknown',path,now))) return reply(429,{error:'rate'},{'Retry-After':'900'});
    const config=await db.prepare('SELECT * FROM config WHERE id=1').first();
    if (path==='/setup') {
      const tok=await digest(v.token);
      if (!config||config.pwd||config.until_ms<=now||!equal(tok,config.setup)) return reply(403,{error:'setup'});
      const salt=random(24), pwd=await verifier(v.password,salt);
      const set=await db.prepare('UPDATE config SET salt=?,pwd=?,setup=NULL,until_ms=0 WHERE id=1 AND pwd IS NULL AND setup=? AND until_ms>?').bind(salt,pwd,tok,now).run();
      if (set.meta.changes!==1) return reply(403,{error:'setup'});
    } else {
      if (!config?.pwd) return reply(409,{error:'not_configured'});
      if (!equal(await verifier(v.password,config.salt),config.pwd)) return reply(401,{error:'password'});
    }
    const token=random(32);
    await db.prepare('INSERT INTO sessions VALUES(?,?)').bind(await digest(token),now+8*60*60*1000).run();
    ctx.waitUntil(db.batch([db.prepare('DELETE FROM sessions WHERE expires_ms<=?').bind(now),db.prepare('DELETE FROM attempts WHERE expires_ms<=?').bind(now)]).catch(()=>{}));
    return reply(200,{token});
   }
   const auth=request.headers.get('Authorization')??'';
   if (!/^Bearer [a-f0-9]{64}$/.test(auth)) return reply(401,{error:'login'});
   const sid=await digest(auth.slice(7));
   const session=await db.prepare('SELECT sid FROM sessions WHERE sid=? AND expires_ms>?').bind(sid,now).first();
   if (!session) return reply(401,{error:'login'});
   if (path==='/logout'&&method==='POST') {
    await db.prepare('DELETE FROM sessions WHERE sid=?').bind(sid).run();
    return reply(200,{ok:true});
   }
   if (path==='/board'&&method==='PUT') {
    let v, diagram;
    try{v=await boundedJSON(request,220000);diagram=clean(v?.diagram);if(!Number.isSafeInteger(v.revision)||v.revision<0)throw new Error('revision');}
    catch{return reply(400,{error:'diagram'});}
    const saved=await db.prepare('UPDATE published SET rev=rev+1,payload=? WHERE id=1 AND rev=? RETURNING rev').bind(JSON.stringify(diagram),v.revision).first();
    return saved ? reply(200,{revision:saved.rev,diagram}) : reply(409,{error:'conflict'});
   }
   return reply(404,{error:'missing'});
  } catch (e) {
   console.error('board_api_failure',{path,method,kind:e?.name??'Error'});
   return reply(503,{error:'temporary'});
  }
 }
};
