import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import worker from './worker.mjs';

test('public view, one-use setup, editor authentication, actual publication, conflict and logout',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 const setup=randomBytes(32).toString('base64url');
 sql.prepare('INSERT INTO config VALUES(1,?,?,NULL,NULL)').run(createHash('sha256').update(setup).digest('hex'),Date.now()+60000);
 const db={
  prepare(text){
   let params=[];
   const s=sql.prepare(text);
   return {
    bind(...args){params=args;return this;},
    first(){return s.get(...params);},
    all(){return {results:s.all(...params)};},
    run(){return {meta:s.run(...params)};}
   };
  },
  async batch(args){return args.map(x=>x.all());}
 };
 const origin='https://smirnovaden-tech.github.io';
 const pwd='fictitious password for CI';
 const body={revision:0,diagram:{nodes:[{id:'one',x:20,y:25,c:0,text:'Проверить дело'}],links:[]}};
 const pending=[];
 async function call(path,method='GET',v,t,sendOrigin=origin) {
  const headers={'CF-Connecting-IP':'192.0.2.1','Origin':sendOrigin};
  if(v!==undefined)headers['Content-Type']='application/json';
  if(t)headers.Authorization='Bearer '+t;
  const r=await worker.fetch(new Request('https://api.example.test'+path,{method,headers,body:v===undefined?undefined:JSON.stringify(v)}),{DB:db},{waitUntil:p=>pending.push(p)});
  return {status:r.status,headers:r.headers,v:r.status===204?null:await r.json()};
 }
 assert.equal((await call('/board')).v.revision,0);
 assert.equal((await call('/board','PUT',body)).status,401);
 assert.equal((await call('/setup','POST',{token:setup,password:pwd},null,'https://other.example')).status,403);
 assert.equal((await call('/login','POST',{password:pwd})).status,409);
 const first=await call('/setup','POST',{token:setup,password:pwd});
 assert.equal(first.status,200);
 assert.equal((await call('/setup','POST',{token:setup,password:pwd})).status,403);
 assert.equal((await call('/login','POST',{password:'deliberately wrong password'})).status,401);
 assert.equal((await call('/board','PUT',{...body,diagram:{nodes:[{id:'wrong'}],links:[]}},first.v.token)).status,400);
 const saved=await call('/board','PUT',body,first.v.token);
 assert.equal(saved.v.revision,1);
 assert.deepEqual((await call('/board')).v.diagram,body.diagram);
 assert.equal((await call('/board','PUT',body,first.v.token)).status,409);
 const second=await call('/login','POST',{password:pwd});
 assert.equal(second.status,200);
 assert.equal((await call('/logout','POST',undefined,second.v.token)).status,200);
 assert.equal((await call('/board','PUT',{...body,revision:1},second.v.token)).status,401);
 for(let i=0;i<8;i++) await call('/login','POST',{password:'another wrong password'});
 assert.equal((await call('/login','POST',{password:pwd})).status,429);
 await Promise.all(pending);sql.close();
});
