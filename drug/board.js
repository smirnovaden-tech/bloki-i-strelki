'use strict';
const $=id=>document.getElementById(id), W=168,H=88, BW=12000,BH=9000, KEY='blocks-board-friend-v1';
const colors=[['Мятный','#dff6ee','#75ab9c'],['Сиреневый','#ebeafa','#9894cf'],['Песочный','#fff0d6','#bc985d'],['Голубой','#e4f2ff','#84a8c6'],['Белый','#ffffff','#a6b8b2']];
const shared=location.hostname==='smirnovaden-tech.github.io' && location.pathname.startsWith('/bloki-i-strelki/drug/');
const repoAPI='https://api.github.com/repos/smirnovaden-tech/bloki-i-strelki-2/contents/';
let canEdit=!shared, session='', publishedSha=null, saving=false, authConfig=undefined;
const svgNS='http://www.w3.org/2000/svg', blank=()=>({nodes:[],links:[]}), id=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2);
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function valid(raw){
 if(!raw||!Array.isArray(raw.nodes)||!Array.isArray(raw.links)||raw.nodes.length>100||raw.links.length>300)throw Error('format');
 const seen=new Set(), links=new Set();
 const nodes=raw.nodes.map(n=>{
  if(!n||typeof n.id!=='string'||!n.id||n.id.length>120||seen.has(n.id)||typeof n.text!=='string'||!n.text.trim()||n.text.length>160||!Number.isFinite(n.x)||!Number.isFinite(n.y)||!colors[n.c])throw Error('block');
  seen.add(n.id);return {id:n.id,text:n.text,x:clamp(n.x,8,BW-W-8),y:clamp(n.y,8,BH-H-8),c:Number(n.c)};
 });
 return {nodes,links:raw.links.map(l=>{
  if(!l||typeof l.id!=='string'||!l.id||l.id.length>120||links.has(l.id)||!seen.has(l.a)||!seen.has(l.b)||l.a===l.b)throw Error('link');
  links.add(l.id);return {id:l.id,a:l.a,b:l.b};
 })};
}
let data=blank(),undo=[],redo=[],selection=null,connect=false,source=null,scale=1,viewX=0,viewY=0,pan=null,branchRoot=null,skipPanClick=false,editing=null,color=0,drag=null,dragFrame=0,lastTap=null,noticeTimer;
function readDraft(){try{const s=localStorage.getItem(KEY);return s?valid(JSON.parse(s)):null;}catch(e){$('saved').textContent='Автосохранение недоступно';return null;}}
if(!shared)data=readDraft()??blank();
const node=key=>data.nodes.find(n=>n.id===key), snapshot=()=>JSON.stringify(data);
function say(message){$('notice').textContent=message;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,3600);}
function remember(){if(!canEdit)return;try{localStorage.setItem(KEY,snapshot());}catch(e){$('saved').textContent='Автосохранение недоступно';say('Браузер не сохранил схему. Скачайте копию через «Файл».');}}
function commit(before){if(before!==snapshot()){undo.push(before);if(undo.length>60)undo.shift();redo=[];remember();}render();}
function mutate(fn){if(!canEdit)return;const before=snapshot();fn();commit(before);}
function undoStep(from,to){if(!canEdit||!from.length)return;to.push(snapshot());data=JSON.parse(from.pop());selection=null;branchRoot=null;stop(false);remember();render();}
function setupSVG(){const defs=document.createElementNS(svgNS,'defs');defs.innerHTML='<marker id="tip" markerWidth="10" markerHeight="10" viewBox="0 0 10 10" orient="auto" refX="9" refY="5" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="#52726a"/></marker><marker id="tipActive" markerWidth="12" markerHeight="12" viewBox="0 0 10 10" orient="auto" refX="9" refY="5" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="#007963"/></marker>';return defs;}
function geometry(a,b){
 const gap=4,ax=a.x+W/2,ay=a.y+H/2,bx=b.x+W/2,by=b.y+H/2;
 const candidates=[];
 const clean=pts=>pts.filter(([x,y],i)=>i===0||x!==pts[i-1][0]||y!==pts[i-1][1]);
 function add(pts,pen=0){candidates.push({pts:clean(pts),pen});}
 const lanes=(a,b)=>[.5,.25,.75,.12,.88].map(f=>a+(b-a)*f);
 const dy=Math.sign(by-ay),dx=Math.sign(bx-ax);
 const sy=ay+dy*H/2,ty=by-dy*(H/2+gap);
 if((ty-sy)*dy>0)lanes(sy,ty).forEach(y=>add(ax===bx?[[ax,sy],[bx,ty]]:[[ax,sy],[ax,y],[bx,y],[bx,ty]]));
 const sx=ax+dx*W/2,tx=bx-dx*(W/2+gap);
 if((tx-sx)*dx>0)lanes(sx,tx).forEach(x=>add(ay===by?[[sx,ay],[tx,by]]:[[sx,ay],[x,ay],[x,by],[tx,by]],4));
 // A side lane also lets arrows go around nearby blocks.
 if(ay!==by)for(const d of [-1,1]){
  const start=ax+d*W/2,end=bx+d*(W/2+gap);
  const x=d<0?Math.min(start,end)-22:Math.max(start,end)+22;
  add([[start,ay],[x,ay],[x,by],[end,by]],32);
 }
 if(ax!==bx)for(const d of [-1,1]){
  const start=ay+d*H/2,end=by+d*(H/2+gap);
  const y=d<0?Math.min(start,end)-22:Math.max(start,end)+22;
  add([[ax,start],[ax,y],[bx,y],[bx,end]],32);
 }
 if(!candidates.length)add([[a.x+W,ay],[a.x+W+24,ay],[a.x+W+24,a.y-23],[ax,a.y-23],[ax,a.y-gap]]);
 const obstacles=data.nodes.filter(n=>n.id!==a.id&&n.id!==b.id);
 function score({pts,pen}){
  let cost=pen+pts.length*9;
  for(let i=1;i<pts.length;i++){
   const [x,y]=pts[i-1],[u,v]=pts[i];
   cost+=Math.abs(x-u)+Math.abs(y-v);
   for(const n of obstacles)if(Math.min(x,u)<n.x+W+7&&Math.max(x,u)>n.x-7&&Math.min(y,v)<n.y+H+7&&Math.max(y,v)>n.y-7)cost+=10000;
  }
  return cost;
 }
 return candidates.reduce((best,c)=>score(c)<score(best)?c:best).pts;
}
function branchMask(){
 if(!branchRoot||!node(branchRoot)){branchRoot=null;return null;}
 const outgoing=new Map(),incoming=new Map();
 for(const l of data.links){
  if(!outgoing.has(l.a))outgoing.set(l.a,[]);
  if(!incoming.has(l.b))incoming.set(l.b,[]);
  outgoing.get(l.a).push(l.b);incoming.get(l.b).push(l.a);
 }
 function walk(map){
  const found=new Set([branchRoot]),queue=[branchRoot];
  for(let i=0;i<queue.length;i++)for(const target of map.get(queue[i])||[]){
   if(!found.has(target)){found.add(target);queue.push(target);}
  }
  return found;
 }
 const descendants=walk(outgoing),ancestors=walk(incoming);
 return {nodes:new Set([...descendants,...ancestors]),links:new Set(data.links.filter(l=>(descendants.has(l.a)&&descendants.has(l.b))||(ancestors.has(l.a)&&ancestors.has(l.b))).map(l=>l.id))};
}
function edges(mask=branchMask()){
 const root=$('edges');root.replaceChildren(setupSVG());
 data.links.forEach(l=>{
  const d=geometry(node(l.a),node(l.b)).map(([x,y],i)=>(i?'L':'M')+x+' '+y).join(' ');
  const hit=document.createElementNS(svgNS,'path'), line=document.createElementNS(svgNS,'path'),active=selection?.kind==='edge'&&selection.id===l.id;
  hit.setAttribute('class','hit');hit.setAttribute('d',d);hit.setAttribute('role','button');hit.setAttribute('tabindex','0');hit.setAttribute('aria-label','Стрелка: '+node(l.a).text+' — '+node(l.b).text);
  const select=e=>{e.stopPropagation();if(!connect&&canEdit){selection={kind:'edge',id:l.id};render();}};
  hit.onclick=select;hit.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(e);}};
  line.setAttribute('class','arrow'+(active?' active':'')+(mask&&!mask.links.has(l.id)?' branch-muted':mask?' branch-on':''));line.setAttribute('d',d);line.setAttribute('marker-end','url(#'+(active||mask?.links.has(l.id)?'tipActive':'tip')+')');
  root.append(line,hit);
 });
}
const view=$('view');
function size(){
 const width=view.clientWidth,height=view.clientHeight;
 viewX=clamp(viewX,Math.min(0,55-BW*scale),Math.max(0,width-55));
 viewY=clamp(viewY,Math.min(0,55-BH*scale),Math.max(0,height-55));
 $('board').style.transform='translate('+viewX+'px,'+viewY+'px) scale('+scale+')';
 view.style.backgroundPosition=viewX+'px '+viewY+'px';
 $('percent').textContent=Math.round(100*scale)+'%';
 $('smaller').disabled=scale<=.2;$('larger').disabled=scale>=2.5;
}
function render(){
 const mask=branchMask();edges(mask);$('blocks').replaceChildren();
 for(const n of data.nodes){
  const b=document.createElement('button');b.type='button';b.className='node';b.dataset.id=n.id;b.style.left=n.x+'px';b.style.top=n.y+'px';
  b.style.setProperty('--fill',colors[n.c][1]);b.style.setProperty('--border',colors[n.c][2]);b.title=n.text;if(mask&&!mask.nodes.has(n.id))b.classList.add('branch-muted');if(branchRoot===n.id)b.classList.add('branch-root');
  const span=document.createElement('span');span.textContent=n.text;b.append(span);
  if(selection?.kind==='node'&&selection.id===n.id)b.classList.add('is-selected');
  if(connect&&source===n.id)b.classList.add('is-source');
  b.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary||drag)return;e.stopPropagation();if(!canEdit)return;b.setPointerCapture(e.pointerId);
   drag={id:n.id,p:e.pointerId,x:e.clientX,y:e.clientY,nx:n.x,ny:n.y,vx:viewX,vy:viewY,b,moved:false,before:snapshot()};
  };
  b.onclick=e=>{e.stopPropagation();if(!canEdit||e.detail===0)tap(n.id);};
  $('blocks').append(b);
 }
 $('empty').hidden=!!data.nodes.length;$('count').textContent=data.nodes.length+' блок. · '+data.links.length+' стрел.';
 $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;$('link').disabled=data.nodes.length<2;
 $('link').setAttribute('aria-pressed',String(connect));$('mode').hidden=!connect;
 $('modeText').textContent=source?'Выберите, куда ведёт стрелка':'Выберите, откуда ведёт стрелка';
 $('selection').hidden=!selection||connect;$('edit').hidden=selection?.kind!=='node';$('fromHere').hidden=selection?.kind!=='node'||data.nodes.length<2;
 $('remove').textContent=selection?.kind==='edge'?'Удалить стрелку':'Удалить';
 if(shared){
  $('accountPanel').hidden=false;document.querySelector('.tools').hidden=!canEdit;
  for(const name of ['add','link','undo','redo','start','demo','load','clear'])$(name).hidden=!canEdit;
  $('loginButton').hidden=canEdit;$('loginButton').textContent=authConfig===null?'Настроить пароль':'Войти для правок';
  $('logoutButton').hidden=$('publishButton').hidden=!canEdit;
  $('publishButton').disabled=saving;
  $('emptyTitle').textContent=canEdit?'Начните с первого блока':'Схема ещё не опубликована';
  $('emptyDetails').textContent=canEdit?'Напишите текст, добавьте второй блок и соедините их стрелкой.':'Когда редактор опубликует схему, она появится здесь.';
  $('saved').textContent=canEdit?'Черновик в этом браузере':'Режим просмотра';
 }
 $('png').disabled=!data.nodes.length;$('clear').disabled=!data.nodes.length;$('backup').disabled=!data.nodes.length;size();
}
function moveDragged(d){
 const n=node(d.id);if(!n)return;
 n.x=clamp(Math.round(d.nx+(d.cx-d.x+d.vx-viewX)/scale),8,BW-W-8);
 n.y=clamp(Math.round(d.ny+(d.cy-d.y+d.vy-viewY)/scale),8,BH-H-8);
 d.b.style.left=n.x+'px';d.b.style.top=n.y+'px';edges();
}
function panWhileDragging(){
 dragFrame=0;const d=drag;if(!d?.moved)return;
 const r=view.getBoundingClientRect(), zone=44;
 const speed=(v,lo,hi)=>v<lo+zone?clamp((lo+zone-v)*.35,0,20):v>hi-zone?-clamp((v-hi+zone)*.35,0,20):0;
 const x=speed(d.cx,r.left,r.right),y=speed(d.cy,r.top,r.bottom);
 if(x||y){viewX+=x;viewY+=y;size();moveDragged(d);}
 dragFrame=requestAnimationFrame(panWhileDragging);
}
window.addEventListener('pointermove',e=>{
 if(!drag||drag.p!==e.pointerId||connect)return;
 drag.cx=e.clientX;drag.cy=e.clientY;
 if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
 drag.moved=true;moveDragged(drag);
 if(!dragFrame)dragFrame=requestAnimationFrame(panWhileDragging);
});
function endDrag(e){
 if(!drag||drag.p!==e.pointerId)return;const d=drag;drag=null;cancelAnimationFrame(dragFrame);dragFrame=0;if(e.type==='pointerup'){
 if(d.moved){selection={kind:'node',id:d.id};lastTap=null;commit(d.before);}
 else tap(d.id);
 }else if(d.moved){data=JSON.parse(d.before);render();}
}
window.addEventListener('pointerup',endDrag);window.addEventListener('pointercancel',endDrag);
function tap(key){
 if(!canEdit){branchRoot=branchRoot===key?null:key;render();return;}
 if(connect){
  if(!source){source=key;render();return;}
  if(source===key){say('Выберите другой блок');return;}
  if(data.links.some(l=>l.a===source&&l.b===key)){say('Эта стрелка уже есть');stop();return;}
  if(data.links.length>=300){say('На доске помещается до 300 стрелок');stop();return;}
  const a=source;stop(false);selection=null;mutate(()=>data.links.push({id:id(),a,b:key}));return;
 }
 const now=Date.now();
 if(selection?.id===key&&lastTap?.id===key&&now-lastTap.time<380){lastTap=null;openEditor(key);return;}
 lastTap={id:key,time:now};branchRoot=branchRoot===key?null:key;selection={kind:'node',id:key};render();
}
function startLink(key=null){if(!canEdit||data.nodes.length<2)return;connect=true;source=key;lastTap=null;branchRoot=null;render();}
function stop(draw=true){connect=false;source=null;lastTap=null;if(draw)render();}
$('link').onclick=()=>connect?stop():startLink(selection?.kind==='node'?selection.id:null);
$('fromHere').onclick=()=>startLink(selection.id);$('cancelLink').onclick=()=>stop();
view.addEventListener('pointerdown',e=>{
 skipPanClick=false;
 if(e.button!==0||!e.isPrimary||e.target.closest('.node,.hit'))return;
 pan={id:e.pointerId,x:e.clientX,y:e.clientY,vx:viewX,vy:viewY,moved:false};
});
window.addEventListener('pointermove',e=>{
 if(!pan||e.pointerId!==pan.id)return;
 const x=e.clientX-pan.x,y=e.clientY-pan.y;
 if(!pan.moved){if(Math.hypot(x,y)<5)return;pan.moved=true;view.setPointerCapture(e.pointerId);view.classList.add('panning');}
 viewX=pan.vx+x;viewY=pan.vy+y;size();
});
function endPan(e){if(!pan||pan.id!==e.pointerId)return;skipPanClick=pan.moved;pan=null;view.classList.remove('panning');}
window.addEventListener('pointerup',endPan);window.addEventListener('pointercancel',endPan);
view.addEventListener('click',e=>{if(skipPanClick){skipPanClick=false;return;}if(e.target.closest('.node,.hit'))return;if(!connect&&(selection||branchRoot)){selection=null;branchRoot=null;render();}});
function remove(){if(!canEdit||!selection)return;const s=selection;selection=null;
 mutate(()=>{if(s.kind==='node'){data.nodes=data.nodes.filter(n=>n.id!==s.id);data.links=data.links.filter(l=>l.a!==s.id&&l.b!==s.id);}else data.links=data.links.filter(l=>l.id!==s.id);});}
$('remove').onclick=remove;$('undo').onclick=()=>undoStep(undo,redo);$('redo').onclick=()=>undoStep(redo,undo);
function palette(){const root=$('palette');if(!root.children.length)colors.forEach(([name,fill,border],i)=>{const b=document.createElement('button');b.type='button';b.title=name;b.setAttribute('aria-label',name);b.style.setProperty('--fill',fill);b.style.setProperty('--border',border);b.onclick=()=>{color=i;palette();};root.append(b);});Array.from(root.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===color)));}
function openEditor(key=null){
 if(!canEdit)return;
 if(!key&&data.nodes.length>=100){say('На доске помещается до 100 блоков');return;}
 if(connect)stop();editing=key;const n=node(key);color=n?.c??0;$('editorTitle').textContent=n?'Текст блока':'Новый блок';$('label').value=n?.text??'';$('label').setCustomValidity('');palette();$('editing').showModal();$('label').focus();
}
function spot(){
 const margin=20,vx=-viewX/scale,vy=-viewY/scale,vw=view.clientWidth/scale,vh=view.clientHeight/scale;
 const x0=clamp(vx+margin,8,BW-W-8),y0=clamp(vy+margin,8,BH-H-8);
 const free=(x,y)=>!data.nodes.some(n=>Math.abs(n.x-x)<W+14&&Math.abs(n.y-y)<H+14);
 const validSpot=(x,y)=>x<=BW-W-8&&y<=BH-H-8&&free(x,y);
 for(let y=y0;y+H<vy+vh-66;y+=H+27)for(let x=x0;x+W<vx+vw-12;x+=W+25)if(validSpot(x,y))return {x,y};
 for(let y=20;y<BH-H-8;y+=H+25)for(let x=20;x<BW-W-8;x+=W+25)if(validSpot(x,y))return {x,y};
 return {x:x0,y:y0};
}
$('add').onclick=$('start').onclick=()=>openEditor();$('edit').onclick=()=>openEditor(selection.id);
$('label').oninput=()=>$('label').setCustomValidity('');
$('cancel').onclick=()=>$('editing').close();
$('form').onsubmit=e=>{
 e.preventDefault();if(!canEdit)return;const text=$('label').value.trim();
 if(!text){$('label').setCustomValidity('Напишите текст блока');$('label').reportValidity();return;}
 let active=node(editing);
 mutate(()=>{if(active){active.text=text;active.c=color;}else{active={id:id(),text,c:color,...spot()};data.nodes.push(active);}selection={kind:'node',id:active.id};});
 $('editing').close();
 if(active.x*scale+viewX<0||(active.x+W)*scale+viewX>view.clientWidth||active.y*scale+viewY<0||(active.y+H)*scale+viewY>view.clientHeight){viewX=22-active.x*scale;viewY=22-active.y*scale;size();}
};
function zoom(next,x=view.clientWidth/2,y=view.clientHeight/2){
 const ns=clamp(next,.2,2.5);if(ns===scale)return;
 const ratio=ns/scale;viewX=x-(x-viewX)*ratio;viewY=y-(y-viewY)*ratio;scale=ns;size();
}
view.addEventListener('wheel',e=>{
 e.preventDefault();
 if(drag||pan?.moved||!e.deltaY)return;
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?view.clientHeight:1),r=view.getBoundingClientRect();
 zoom(scale*Math.exp(-delta*.002),e.clientX-r.left,e.clientY-r.top);
},{passive:false});
function bounds(){
 if(!data.nodes.length)return {x:0,y:0,w:1,h:1};
 const pts=data.nodes.flatMap(n=>[[n.x,n.y],[n.x+W,n.y+H]]);
 for(const l of data.links)pts.push(...geometry(node(l.a),node(l.b)));
 const x=Math.min(...pts.map(p=>p[0]))-23,y=Math.min(...pts.map(p=>p[1]))-23;
 return {x,y,w:Math.max(...pts.map(p=>p[0]))+23-x,h:Math.max(...pts.map(p=>p[1]))+23-y};
}
function fit(){
 if(!data.nodes.length){scale=1;viewX=viewY=0;size();return;}
 const b=bounds();scale=clamp(Math.min(view.clientWidth/b.w,(view.clientHeight-58)/b.h,1.25),.2,1.25);
 viewX=(view.clientWidth-b.w*scale)/2-b.x*scale;viewY=(view.clientHeight-58-b.h*scale)/2-b.y*scale;size();
}
$('smaller').onclick=()=>zoom(scale*.86);$('larger').onclick=()=>zoom(scale*1.16);$('fit').onclick=()=>{branchRoot=null;render();fit();};
$('demo').onclick=()=>{
 if(data.nodes.length)return;
 const ids=[id(),id(),id()];
 mutate(()=>{data={nodes:[
  {id:ids[0],x:128,y:38,text:'Проверить документы',c:0},
  {id:ids[1],x:24,y:182,text:'Всё в порядке: дальше',c:1},
  {id:ids[2],x:232,y:182,text:'Не хватает данных: уточнить',c:2}
 ],links:[{id:id(),a:ids[0],b:ids[1]},{id:id(),a:ids[0],b:ids[2]}]};});fit();
};
function menu(open){$('menu').hidden=!open;$('options').setAttribute('aria-expanded',String(open));}
$('options').onclick=()=>menu($('menu').hidden);
document.addEventListener('click',e=>{if(!e.target.closest('.file-actions'))menu(false);});
$('clear').onclick=()=>{menu(false);if(data.nodes.length&&confirm('Очистить доску? Действие можно отменить, пока эта страница открыта.')){selection=null;branchRoot=null;stop(false);mutate(()=>{data=blank();});fit();}};
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);}
$('backup').onclick=()=>{menu(false);download(new Blob([snapshot()],{type:'application/json'}),'Схема.json');};
$('load').onclick=()=>{menu(false);$('file').click();};
$('file').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{if(file.size>500000)throw Error();const loaded=valid(JSON.parse(await file.text()));
 if(data.nodes.length&&!confirm('Заменить текущую схему? Чтобы вернуться, нажмите «Отменить действие».'))return;
 selection=null;branchRoot=null;stop(false);mutate(()=>{data=loaded;});fit();say('Схема открыта');}catch(e){say('Не удалось открыть файл. Выберите JSON, сохранённый в редакторе.');}
};
function rows(ctx,s,max){
 const result=[];for(const p of s.split('\n')){let line='';for(const word of p.split(/\s+/)){const trial=line?line+' '+word:word;if(ctx.measureText(trial).width<=max){line=trial;continue;}if(line)result.push(line);line='';for(const ch of word){if(ctx.measureText(line+ch).width>max){result.push(line);line='';}line+=ch;}}result.push(line);}if(result.length>4)result.splice(3,result.length,result[3].slice(0,-1)+'…');return result;
}
$('png').onclick=()=>{
 menu(false);if(!data.nodes.length)return;
 try{
 const b=bounds(),canvas=document.createElement('canvas'),density=Math.min(2,3400/b.w,3400/b.h);canvas.width=Math.ceil(b.w*density);canvas.height=Math.ceil(b.h*density);
 const ctx=canvas.getContext('2d');ctx.scale(density,density);ctx.translate(-b.x,-b.y);ctx.fillStyle='#f0f6f4';ctx.fillRect(b.x,b.y,b.w,b.h);
 ctx.fillStyle='#b9cac5';for(let x=b.x+9;x<b.x+b.w;x+=Math.max(20,8/density))for(let y=b.y+9;y<b.y+b.h;y+=Math.max(20,8/density)){ctx.beginPath();ctx.arc(x,y,.8,0,Math.PI*2);ctx.fill();}
 for(const l of data.links){
 const pts=geometry(node(l.a),node(l.b)),[x,y]=pts[0],[a,d]=pts.at(-1),[u,v]=pts.at(-2);
 ctx.lineWidth=2.5;ctx.strokeStyle=ctx.fillStyle='#52726a';ctx.beginPath();ctx.moveTo(x,y);for(const pt of pts.slice(1))ctx.lineTo(...pt);ctx.stroke();const angle=Math.atan2(d-v,a-u);ctx.save();ctx.translate(a,d);ctx.rotate(angle);ctx.beginPath();ctx.moveTo(1,0);ctx.lineTo(-9,-5);ctx.lineTo(-9,5);ctx.closePath();ctx.fill();ctx.restore();}

 for(const n of data.nodes){ctx.lineWidth=1.5;ctx.fillStyle=colors[n.c][1];ctx.strokeStyle=colors[n.c][2];ctx.beginPath();ctx.roundRect(n.x,n.y,W,H,14);ctx.fill();ctx.stroke();ctx.fillStyle='#152c28';ctx.font='650 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';const lines=rows(ctx,n.text,W-22);lines.forEach((s,i)=>ctx.fillText(s,n.x+W/2,n.y+H/2+(i-(lines.length-1)/2)*17,W-22));}
 canvas.toBlob(blob=>{if(blob)download(blob,'Схема.png');else say('Не удалось скачать PNG');},'image/png');
 }catch(e){say('Не удалось скачать PNG');}
};
document.addEventListener('keydown',e=>{
 if($('editing').open||$('signing').open||e.target.matches('input,textarea'))return;
 if(e.key==='Escape'){menu(false);if(connect)stop();else{selection=null;branchRoot=null;render();}return;}
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?undoStep(redo,undo):undoStep(undo,redo);}
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='y'){e.preventDefault();undoStep(redo,undo);}
 if(e.key==='Delete'&&selection){e.preventDefault();remove();}
});
// Public files are served by GitHub Pages; writes use the GitHub Contents API.
const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
const b64=bytes=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const rand=n=>crypto.getRandomValues(new Uint8Array(n));
async function keyFor(password,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealToken(token,password){
 const salt=rand(16),iv=rand(12),key=await keyFor(password,salt);
 const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(token)));
 return {version:1,salt:b64(salt),iv:b64(iv),ct:b64(ct)};
}
function checkAuth(o){
 if(o===null)return null;
 if(!o||o.version!==1||typeof o.salt!=='string'||typeof o.iv!=='string'||typeof o.ct!=='string'||o.ct.length>1000||un64(o.salt).length!==16||un64(o.iv).length!==12||un64(o.ct).length<17)throw Error('format');
 return o;
}
async function openToken(o,password){
 checkAuth(o);
 const key=await keyFor(password,un64(o.salt));
 try{return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(o.iv)},key,un64(o.ct)));}
 catch{throw Error('password');}
}
async function requestJSON(url,options={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
 try{
  let r;try{r=await fetch(url,{...options,signal:controller.signal,cache:'no-store'});}catch(e){throw Error(e.name==='AbortError'?'timeout':'network');}
  let v;try{v=await r.json();}catch{throw Object.assign(Error('server_response'),{http:r.status});}
  if(!r.ok)throw Object.assign(Error(r.status===401?'token':r.status===403?'permission':r.status===409||r.status===422?'conflict':r.status===429?'rate':'server_response'),{http:r.status});
  return v;
 }finally{clearTimeout(timeout);}
}
async function staticJSON(file){
 const entry=await requestJSON(repoAPI+file+'?ref=main&t='+Date.now());
 if(entry.encoding!=='base64'||typeof entry.content!=='string')throw Error('format');
 return JSON.parse(dec.decode(un64(entry.content)));
}
async function ghGet(file,token){
 const o=await requestJSON(repoAPI+file+'?ref=main&t='+Date.now(),{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token}});
 if(o.encoding!=='base64'||typeof o.sha!=='string'||typeof o.content!=='string')throw Error('format');
 return {sha:o.sha,value:JSON.parse(dec.decode(un64(o.content)))};
}
async function ghPut(file,value,sha,token,message){
 const r=await requestJSON(repoAPI+file,{method:'PUT',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({message,content:b64(enc.encode(JSON.stringify(value,null,2)+'\n')),sha,branch:'main'})});
 if(typeof r.content?.sha!=='string')throw Error('server_response');
 return r.content.sha;
}
function sameDiagram(a,b){try{return JSON.stringify(valid(a))===JSON.stringify(valid(b));}catch{return false;}}
function resetBoard(diagram){
 data=valid(diagram);undo=[];redo=[];selection=null;branchRoot=null;stop(false);render();fit();
}
async function loadPublished(){return valid(await staticJSON('board.json'));}
async function loadAuth(){authConfig=checkAuth(await staticJSON('auth.json'));render();return authConfig;}
function showSign(){
 const setup=authConfig===null;
 $('signTitle').textContent=setup?'Настроить пароль редактора':'Вход для правок';
 $('signHelp').hidden=!setup;$('keySetup').hidden=!setup;$('githubKey').required=setup;$('githubKey').value='';
 $('signError').hidden=true;$('password').value='';$('password').autocomplete=setup?'new-password':'current-password';
 $('showPassword').checked=false;$('password').type='password';
 $('submitSign').textContent=setup?'Установить пароль':'Войти';
 if(!$('signing').open)$('signing').showModal();$('password').focus();
}
$('loginButton').onclick=async()=>{
 if(authConfig===undefined){try{await loadAuth();}catch{say('Не удалось загрузить настройки входа с GitHub Pages.');return;}}
 showSign();
};
$('cancelSign').onclick=()=>$('signing').close();
$('signing').addEventListener('close',()=>{$('password').value='';$('githubKey').value='';});
$('showPassword').onchange=()=>$('password').type=$('showPassword').checked?'text':'password';
$('generatePassword').onclick=()=>{$('password').value=b64(rand(18)).replace(/\+/g,'-').replace(/\//g,'_');$('showPassword').checked=true;$('password').type='text';};
$('signForm').onsubmit=async e=>{
 e.preventDefault();if($('submitSign').disabled)return;$('submitSign').disabled=true;$('signError').hidden=true;
 const password=$('password').value, setup=authConfig===null;
 try{
  let token,fresh;
  if(setup){
   token=$('githubKey').value.trim();
   if(!/^github_pat_[A-Za-z0-9_]+$/.test(token))throw Error('key_format');
   if(password.length<20||password.length>128)throw Error('input');
   const current=await ghGet('auth.json',token);
   if(checkAuth(current.value)!==null){authConfig=current.value;throw Error('already_setup');}
   fresh=await ghGet('board.json',token);valid(fresh.value);
   const sealed=await sealToken(token,password);
   await ghPut('auth.json',sealed,current.sha,token,'Настроить защищённый доступ к редактору');
   authConfig=sealed;
  }else{
   if(authConfig===undefined)await loadAuth();
   if(!authConfig)throw Error('not_configured');
   token=await openToken(authConfig,password);
   fresh=await ghGet('board.json',token);valid(fresh.value);
  }
  session=token;publishedSha=fresh.sha;canEdit=true;
  const draft=readDraft(),live=valid(fresh.value);
  const restore=draft&&!sameDiagram(draft,live)&&confirm('В этом браузере есть сохранённый черновик. Продолжить работу с ним? Отмена — открыть опубликованную схему.');
  $('signing').close();resetBoard(restore?draft:live);
  say('Правки сохраняются в браузере. Для общего просмотра нажмите «Опубликовать».');
 }catch(e){
  const messages={network:'Не удалось связаться с GitHub API. Проверьте соединение.',timeout:'GitHub не ответил вовремя.',server_response:'GitHub вернул неожиданный ответ.',password:'Пароль не подошёл.',token:'Ключ GitHub недействителен или истёк.',permission:'GitHub отказал в доступе. Проверьте права ключа и репозиторий.',not_configured:'Владелец ещё не настроил доступ.',already_setup:'Доступ уже настроен. Закройте окно и войдите с паролем.',rate:'GitHub ограничил число запросов. Попробуйте позже.',input:'Придумайте стойкий пароль от 20 символов или сгенерируйте его.',key_format:'Нужен fine-grained ключ GitHub (начинается с github_pat_).',conflict:'Файл уже изменился. Обновите страницу.',format:'Файл настроек повреждён.'};
  $('signError').textContent=messages[e.message]||'Не удалось выполнить вход.';$('signError').hidden=false;
 }finally{$('password').value='';$('githubKey').value='';$('submitSign').disabled=false;}
};
async function endSession(){
 session='';publishedSha=null;canEdit=false;
 render();try{const fresh=await loadPublished();if(!canEdit)resetBoard(fresh);}catch{say('Не удалось обновить опубликованную схему.');}
}
$('logoutButton').onclick=()=>{if(!saving)endSession();};
$('publishButton').onclick=async()=>{
 if(!canEdit||saving)return;
 if(!publishedSha){say('Войдите заново, чтобы сохранить общую схему. Черновик остался в браузере.');return;}
 if(!confirm(data.nodes.length?'Сохранить общую схему? Её увидит любой, у кого есть ссылка.':'Сохранить пустую доску вместо текущей общей схемы?'))return;
 const draft=valid(JSON.parse(snapshot()));saving=true;render();
 try{
  publishedSha=await ghPut('board.json',draft,publishedSha,session,'Сохранить схему');
  say('Схема сохранена. Общая ссылка обновится через несколько минут.');
 }catch(e){
  if(e.http===401){await endSession();say('Ключ GitHub недействителен. Черновик сохранён.');}
  else if(e.http===409||e.http===422){publishedSha=null;say('Другой редактор изменил схему. Сохраните копию черновика и войдите снова.');}
  else{
   try{const live=await ghGet('board.json',session);if(sameDiagram(live.value,draft)){publishedSha=live.sha;say('Схема сохранена.');return;}}catch{}
   say(e.http===403?'GitHub отказал в записи. Проверьте права ключа.':'Не удалось подтвердить сохранение. Черновик остался в браузере.');
  }
 }finally{saving=false;render();}
};
new ResizeObserver(size).observe(view);
render();if(data.nodes.length)fit();
if(shared){
 loadPublished().then(fresh=>{if(!canEdit)resetBoard(fresh);}).catch(()=>{if(!canEdit)say('Не удалось загрузить опубликованную схему с GitHub Pages.');});
 loadAuth().catch(()=>{});
}
