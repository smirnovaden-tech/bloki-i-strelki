'use strict';
const $=id=>document.getElementById(id), W=168,H=88, BW=1900,BH=1500, KEY='blocks-board-v1';
const colors=[['Мятный','#dff6ee','#75ab9c'],['Сиреневый','#ebeafa','#9894cf'],['Песочный','#fff0d6','#bc985d'],['Голубой','#e4f2ff','#84a8c6'],['Белый','#ffffff','#a6b8b2']];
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
let data=blank(),undo=[],redo=[],selection=null,connect=false,source=null,scale=1,editing=null,color=0,drag=null,lastTap=null,noticeTimer;
try{const s=localStorage.getItem(KEY);if(s)data=valid(JSON.parse(s));}catch(e){$('saved').textContent='Автосохранение недоступно';}
const node=key=>data.nodes.find(n=>n.id===key), snapshot=()=>JSON.stringify(data);
function say(message){$('notice').textContent=message;$('notice').hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,3600);}
function remember(){try{localStorage.setItem(KEY,snapshot());}catch(e){$('saved').textContent='Автосохранение недоступно';say('Браузер не сохранил схему. Скачайте копию через «Файл».');}}
function commit(before){if(before!==snapshot()){undo.push(before);if(undo.length>60)undo.shift();redo=[];remember();}render();}
function mutate(fn){const before=snapshot();fn();commit(before);}
function history(from,to){if(!from.length)return;to.push(snapshot());data=JSON.parse(from.pop());selection=null;stop(false);remember();render();}
function setupSVG(){const defs=document.createElementNS(svgNS,'defs');defs.innerHTML='<marker id="tip" markerWidth="10" markerHeight="10" viewBox="0 0 10 10" orient="auto" refX="9" refY="5" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="#52726a"/></marker><marker id="tipActive" markerWidth="12" markerHeight="12" viewBox="0 0 10 10" orient="auto" refX="9" refY="5" markerUnits="userSpaceOnUse"><path d="M0 0 L10 5 L0 10 z" fill="#007963"/></marker>';return defs;}
function geometry(a,b){
 const dx=b.x-a.x,dy=b.y-a.y,dirX=dx>=0?1:-1,dirY=dy>=0?1:-1;
 if(Math.abs(dx)>=Math.abs(dy)*1.3){
  const x1=a.x+(dirX>0?W:0),x2=b.x+(dirX>0?0:W)+(-dirX*4),y1=a.y+H/2,y2=b.y+H/2,g=Math.max(24,Math.abs(x1-x2)*.53);
  if((x2-x1)*dirX>8)return [x1,y1,x1+dirX*g,y1,x2-dirX*g,y2,x2,y2];
 }
 const x1=a.x+W/2,x2=b.x+W/2,y1=a.y+(dirY>0?H:0),y2=b.y+(dirY>0?0:H)-dirY*4,g=Math.max(24,Math.abs(y1-y2)*.53);
 return [x1,y1,x1,y1+dirY*g,x2,y2-dirY*g,x2,y2];
}
function edges(){
 const root=$('edges');root.replaceChildren(setupSVG());
 data.links.forEach(l=>{
  const [x,y,j,k,u,v,a,b]=geometry(node(l.a),node(l.b)),d='M '+x+' '+y+' C '+j+' '+k+' '+u+' '+v+' '+a+' '+b;
  const hit=document.createElementNS(svgNS,'path'), line=document.createElementNS(svgNS,'path'),active=selection?.kind==='edge'&&selection.id===l.id;
  hit.setAttribute('class','hit');hit.setAttribute('d',d);hit.setAttribute('role','button');hit.setAttribute('tabindex','0');hit.setAttribute('aria-label','Стрелка: '+node(l.a).text+' — '+node(l.b).text);
  const select=e=>{e.stopPropagation();if(!connect){selection={kind:'edge',id:l.id};render();}};
  hit.onclick=select;hit.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(e);}};
  line.setAttribute('class','arrow'+(active?' active':''));line.setAttribute('d',d);line.setAttribute('marker-end','url(#'+(active?'tipActive':'tip')+')');
  root.append(line,hit);
 });
}
const view=$('view');
function size(){
 const width=Math.max(view.clientWidth,BW*scale),height=Math.max(view.clientHeight,BH*scale);
 $('spacer').style.width=width+'px';$('spacer').style.height=height+'px';$('board').style.transform='scale('+scale+')';$('percent').textContent=Math.round(100*scale)+'%';
 $('smaller').disabled=scale<=.2;$('larger').disabled=scale>=1.8;
}
function render(){
 edges();$('blocks').replaceChildren();
 for(const n of data.nodes){
  const b=document.createElement('button');b.type='button';b.className='node';b.dataset.id=n.id;b.style.left=n.x+'px';b.style.top=n.y+'px';
  b.style.setProperty('--fill',colors[n.c][1]);b.style.setProperty('--border',colors[n.c][2]);b.title=n.text;
  const span=document.createElement('span');span.textContent=n.text;b.append(span);
  if(selection?.kind==='node'&&selection.id===n.id)b.classList.add('is-selected');
  if(connect&&source===n.id)b.classList.add('is-source');
  b.onpointerdown=e=>{
   if(e.button!==0)return;e.stopPropagation();b.setPointerCapture(e.pointerId);
   drag={id:n.id,p:e.pointerId,x:e.clientX,y:e.clientY,nx:n.x,ny:n.y,b,moved:false,before:snapshot()};
  };
  b.onclick=e=>{e.stopPropagation();if(e.detail===0)tap(n.id);};
  $('blocks').append(b);
 }
 $('empty').hidden=!!data.nodes.length;$('count').textContent=data.nodes.length+' блок. · '+data.links.length+' стрел.';
 $('undo').disabled=!undo.length;$('redo').disabled=!redo.length;$('link').disabled=data.nodes.length<2;
 $('link').setAttribute('aria-pressed',String(connect));$('mode').hidden=!connect;
 $('modeText').textContent=source?'Выберите, куда ведёт стрелка':'Выберите, откуда ведёт стрелка';
 $('selection').hidden=!selection||connect;$('edit').hidden=selection?.kind!=='node';$('fromHere').hidden=selection?.kind!=='node'||data.nodes.length<2;
 $('remove').textContent=selection?.kind==='edge'?'Удалить стрелку':'Удалить';
 $('png').disabled=!data.nodes.length;$('clear').disabled=!data.nodes.length;$('backup').disabled=!data.nodes.length;size();
}
window.addEventListener('pointermove',e=>{
 if(!drag||drag.p!==e.pointerId||connect)return;
 const x=e.clientX-drag.x,y=e.clientY-drag.y;if(!drag.moved&&Math.hypot(x,y)<5)return;
 drag.moved=true;const n=node(drag.id);
 n.x=clamp(Math.round(drag.nx+x/scale),8,BW-W-8);n.y=clamp(Math.round(drag.ny+y/scale),8,BH-H-8);
 drag.b.style.left=n.x+'px';drag.b.style.top=n.y+'px';edges();
});
function endDrag(e){
 if(!drag||drag.p!==e.pointerId)return;const d=drag;drag=null;if(e.type==='pointerup'){
 if(d.moved){selection={kind:'node',id:d.id};lastTap=null;commit(d.before);}
 else tap(d.id);
 }else if(d.moved){data=JSON.parse(d.before);render();}
}
window.addEventListener('pointerup',endDrag);window.addEventListener('pointercancel',endDrag);
function tap(key){
 if(connect){
  if(!source){source=key;render();return;}
  if(source===key){say('Выберите другой блок');return;}
  if(data.links.some(l=>l.a===source&&l.b===key)){say('Эта стрелка уже есть');stop();return;}
  if(data.links.length>=300){say('На доске помещается до 300 стрелок');stop();return;}
  const a=source;stop(false);selection=null;mutate(()=>data.links.push({id:id(),a,b:key}));return;
 }
 const now=Date.now();
 if(selection?.id===key&&lastTap?.id===key&&now-lastTap.time<380){lastTap=null;openEditor(key);return;}
 lastTap={id:key,time:now};selection={kind:'node',id:key};render();
}
function startLink(key=null){if(data.nodes.length<2)return;connect=true;source=key;lastTap=null;render();}
function stop(draw=true){connect=false;source=null;lastTap=null;if(draw)render();}
$('link').onclick=()=>connect?stop():startLink(selection?.kind==='node'?selection.id:null);
$('fromHere').onclick=()=>startLink(selection.id);$('cancelLink').onclick=()=>stop();
view.addEventListener('click',e=>{if(e.target.closest('.node,.hit'))return;if(!connect&&selection){selection=null;render();}});
function remove(){if(!selection)return;const s=selection;selection=null;
 mutate(()=>{if(s.kind==='node'){data.nodes=data.nodes.filter(n=>n.id!==s.id);data.links=data.links.filter(l=>l.a!==s.id&&l.b!==s.id);}else data.links=data.links.filter(l=>l.id!==s.id);});}
$('remove').onclick=remove;$('undo').onclick=()=>history(undo,redo);$('redo').onclick=()=>history(redo,undo);
function palette(){const root=$('palette');if(!root.children.length)colors.forEach(([name,fill,border],i)=>{const b=document.createElement('button');b.type='button';b.title=name;b.setAttribute('aria-label',name);b.style.setProperty('--fill',fill);b.style.setProperty('--border',border);b.onclick=()=>{color=i;palette();};root.append(b);});Array.from(root.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===color)));}
function openEditor(key=null){
 if(!key&&data.nodes.length>=100){say('На доске помещается до 100 блоков');return;}
 if(connect)stop();editing=key;const n=node(key);color=n?.c??0;$('editorTitle').textContent=n?'Текст блока':'Новый блок';$('label').value=n?.text??'';$('label').setCustomValidity('');palette();$('editing').showModal();$('label').focus();
}
function spot(){
 const margin=20,vx=view.scrollLeft/scale,vy=view.scrollTop/scale,vw=view.clientWidth/scale,vh=view.clientHeight/scale;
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
 e.preventDefault();const text=$('label').value.trim();
 if(!text){$('label').setCustomValidity('Напишите текст блока');$('label').reportValidity();return;}
 let active=node(editing);
 mutate(()=>{if(active){active.text=text;active.c=color;}else{active={id:id(),text,c:color,...spot()};data.nodes.push(active);}selection={kind:'node',id:active.id};});
 $('editing').close();
 if(active.x*scale<view.scrollLeft||(active.x+W)*scale>view.scrollLeft+view.clientWidth||active.y*scale<view.scrollTop||(active.y+H)*scale>view.scrollTop+view.clientHeight){view.scrollTo(Math.max(0,active.x*scale-22),Math.max(0,active.y*scale-22));}
};
function zoom(next,center=true){const x=view.scrollLeft+(center?view.clientWidth/2:0),y=view.scrollTop+(center?view.clientHeight/2:0),ratio=next/scale;scale=next;size();view.scrollTo(x*ratio-(center?view.clientWidth/2:0),y*ratio-(center?view.clientHeight/2:0));}
function bounds(){
 if(!data.nodes.length)return {x:0,y:0,w:1,h:1};
 const x=Math.min(...data.nodes.map(n=>n.x))-27,y=Math.min(...data.nodes.map(n=>n.y))-27;
 return {x,y,w:Math.max(...data.nodes.map(n=>n.x+W))+27-x,h:Math.max(...data.nodes.map(n=>n.y+H))+27-y};
}
function fit(){
 if(!data.nodes.length){zoom(1,false);view.scrollTo(0,0);return;}
 const b=bounds();scale=clamp(Math.min(view.clientWidth/b.w,(view.clientHeight-58)/b.h,1.25),.2,1.25);size();
 view.scrollTo(Math.max(0,b.x*scale-(view.clientWidth-b.w*scale)/2),Math.max(0,b.y*scale-(view.clientHeight-58-b.h*scale)/2));
}
$('smaller').onclick=()=>zoom(Math.max(.2,scale*.86));$('larger').onclick=()=>zoom(Math.min(1.8,scale*1.16));$('fit').onclick=fit;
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
$('clear').onclick=()=>{menu(false);if(data.nodes.length&&confirm('Очистить доску? Действие можно отменить, пока эта страница открыта.')){selection=null;stop(false);mutate(()=>{data=blank();});fit();}};
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);}
$('backup').onclick=()=>{menu(false);download(new Blob([snapshot()],{type:'application/json'}),'Схема.json');};
$('load').onclick=()=>{menu(false);$('file').click();};
$('file').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{if(file.size>500000)throw Error();const loaded=valid(JSON.parse(await file.text()));
 if(data.nodes.length&&!confirm('Заменить текущую схему? Чтобы вернуться, нажмите «Отменить действие».'))return;
 selection=null;stop(false);mutate(()=>{data=loaded;});fit();say('Схема открыта');}catch(e){say('Не удалось открыть файл. Выберите JSON, сохранённый в редакторе.');}
};
function rows(ctx,s,max){
 const result=[];for(const p of s.split('\n')){let line='';for(const word of p.split(/\s+/)){const trial=line?line+' '+word:word;if(ctx.measureText(trial).width<=max){line=trial;continue;}if(line)result.push(line);line='';for(const ch of word){if(ctx.measureText(line+ch).width>max){result.push(line);line='';}line+=ch;}}result.push(line);}if(result.length>4)result.splice(3,result.length,result[3].slice(0,-1)+'…');return result;
}
$('png').onclick=()=>{
 menu(false);if(!data.nodes.length)return;
 try{
 const b=bounds(),canvas=document.createElement('canvas');canvas.width=Math.ceil(b.w*2);canvas.height=Math.ceil(b.h*2);
 const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.translate(-b.x,-b.y);ctx.fillStyle='#f0f6f4';ctx.fillRect(b.x,b.y,b.w,b.h);
 ctx.fillStyle='#b9cac5';for(let x=b.x+9;x<b.x+b.w;x+=20)for(let y=b.y+9;y<b.y+b.h;y+=20){ctx.beginPath();ctx.arc(x,y,.8,0,Math.PI*2);ctx.fill();}
 for(const l of data.links){
 const [x,y,j,k,u,v,a,d]=geometry(node(l.a),node(l.b));ctx.lineWidth=2.5;ctx.strokeStyle=ctx.fillStyle='#52726a';ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(j,k,u,v,a,d);ctx.stroke();const angle=Math.atan2(d-v,a-u);ctx.save();ctx.translate(a,d);ctx.rotate(angle);ctx.beginPath();ctx.moveTo(1,0);ctx.lineTo(-9,-5);ctx.lineTo(-9,5);ctx.closePath();ctx.fill();ctx.restore();}
 for(const n of data.nodes){ctx.lineWidth=1.5;ctx.fillStyle=colors[n.c][1];ctx.strokeStyle=colors[n.c][2];ctx.beginPath();ctx.roundRect(n.x,n.y,W,H,14);ctx.fill();ctx.stroke();ctx.fillStyle='#152c28';ctx.font='650 15px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';const lines=rows(ctx,n.text,W-22);lines.forEach((s,i)=>ctx.fillText(s,n.x+W/2,n.y+H/2+(i-(lines.length-1)/2)*17,W-22));}
 canvas.toBlob(blob=>{if(blob)download(blob,'Схема.png');else say('Не удалось скачать PNG');},'image/png');
 }catch(e){say('Не удалось скачать PNG');}
};
document.addEventListener('keydown',e=>{
 if($('editing').open||e.target.matches('input,textarea'))return;
 if(e.key==='Escape'){menu(false);if(connect)stop();else{selection=null;render();}return;}
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?history(redo,undo):history(undo,redo);}
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='y'){e.preventDefault();history(redo,undo);}
 if(e.key==='Delete'&&selection){e.preventDefault();remove();}
});
new ResizeObserver(size).observe(view);
render();if(data.nodes.length)fit();
