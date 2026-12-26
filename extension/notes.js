// Notes, kept on this Mac by the chat server, so every browser shows the same ones. Pages side by side: the titles, then each note, text with any pasted images under it. They save as you type.
const $=id=>document.getElementById(id),X='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const API=chrome.runtime.getManifest().host_permissions[0].replace('*','api/notes');
// This browser holds only what the server doesn't have yet: a change goes in here first, and out once the server has it.
const opened=new Promise((ok,no)=>{
  const r=indexedDB.open('notes',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('notes',{keyPath:'id'});r.result.createObjectStore('images',{keyPath:'id'})};
  r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
});
async function db(mode,run){  // run gets the two stores; resolves once everything is written
  const t=(await opened).transaction(['notes','images'],mode),out=run(t.objectStore('notes'),t.objectStore('images'));
  return new Promise((ok,no)=>{t.oncomplete=()=>ok(out);t.onerror=t.onabort=()=>no(t.error)});
}
const waiting=()=>db('readonly',(n,s)=>[n.getAll(),s.getAll()]).then(r=>r.map(q=>q.result.sort((a,b)=>a.at-b.at)));
let edits=0;
const save=run=>{edits++;return db('readwrite',(n,s)=>{
  const store=o=>({put:x=>o.put({...x,v:crypto.randomUUID()}),delete:id=>o.put({id,gone:true,v:crypto.randomUUID()})});
  run(store(n),store(s));
}).then(sync,fail)};
async function call(path,init){
  const r=await fetch(API+path,{cache:'no-store',...init,headers:{'X-Instinct':'1',...init?.headers}});
  if(!r.ok)throw Error((r.status!==404&&(await r.json().catch(()=>({}))).error)||'the chats need a restart');
  return r;
}
const send=()=>navigator.locks.request('notes',async()=>{  // one window at a time, so an older change never lands last
  const [notes,images]=await waiting();
  for(const [k,list] of [notes,images].entries())for(const x of list){
    await (k&&!x.gone?call(`/${x.id}?note=${x.note}&at=${x.at}`,{method:'POST',body:x.blob,headers:{'Content-Type':x.blob.type}})
      :call('',{method:'POST',body:JSON.stringify(x)}));
    await db('readwrite',(...stores)=>{const o=stores[k],q=o.get(x.id);q.onsuccess=()=>{if(q.result?.v===x.v)o.delete(x.id)}});  // unless it changed again meanwhile
  }
});
let running=false,more=false,rev='',first=true;
async function sync(){
  if(running){more=true;return}
  running=true;
  try{
    do{
      more=false;const at=edits;
      await send();
      const r=await(await call('?rev='+rev)).json();
      if(!r.notes)continue;
      const have=new Map(all().flatMap(a=>a.images).map(i=>[i.id,i]));
      for(const n of r.notes)n.images=await Promise.all(n.images.map(async id=>have.get(id)||{id,note:n.id,blob:await(await call('/'+id)).blob()}));
      if(at!==edits){more=true;continue}  // something changed here while asking
      show(r.notes);rev=r.rev;first=false;
    }while(more);
    $('err')?.remove();
  }catch(e){
    fail(e);
    if(first&&!all().length){const [notes,images]=await waiting();show(notes.filter(n=>!n.gone).map(n=>({...n,images:images.filter(i=>i.note===n.id)})))}
  }finally{running=false}
}
function fail(e){
  const p=$('err')||document.createElement('p'),t=e instanceof TypeError?"Can't reach your notes. Changes save once the chats are running.":`Not saved yet: ${e?.message||'storage error'}`;
  p.id='err';p.setAttribute('role','alert');if(p.textContent!==t)p.textContent=t;if(!p.isConnected)$('notes').before(p);
}
const quiet=(label,html)=>{const b=document.createElement('button');b.type='button';b.className='quiet';b.title=label;b.setAttribute('aria-label',label);b.innerHTML=html;return b};
const grows=CSS.supports('field-sizing','content'),fit=t=>{if(!grows){t.style.height='';t.style.height=t.scrollHeight+'px'}};

function card(note,images=[]){  // note: {id,at,text}
  const el=document.createElement('article'),t=document.createElement('textarea'),pics=document.createElement('div');
  el.id=note.id;el.note=note;el.images=images;
  t.value=images.length?note.text.trimEnd():note.text;t.rows=1;t.placeholder='Note';t.setAttribute('aria-label','Note');
  t.oninput=()=>{note.text=t.value;fit(t);fresh=false;undo=null;bar();save(n=>n.put(note))};
  pics.className='pics';
  const draw=()=>{
    pics.replaceChildren(...images.map(im=>{
      const f=document.createElement('figure'),a=document.createElement('a'),i=new Image(),d=quiet('Remove image',X);
      im.url??=URL.createObjectURL(im.blob);
      a.href=im.url;a.target='_blank';a.title='Open image';i.src=im.url;i.alt='';a.append(i);
      d.onclick=()=>{images.splice(images.indexOf(im),1);draw();bar();save((n,s)=>s.delete(im.id))};
      f.append(a,d);return f;
    }));
  };
  el.addImages=files=>{
    const add=files.map((blob,k)=>({id:crypto.randomUUID(),note:note.id,at:Date.now()+k,blob}));
    if(t.value!==t.value.trimEnd()){  // blank lines at the end would push the images out of sight
      const at=t.selectionStart;note.text=t.value=t.value.trimEnd();t.setSelectionRange(at,at);fit(t);
    }
    images.push(...add);draw();undo=null;bar();
    const f=pics.lastChild,i=f.querySelector('img');i.decode().catch(()=>{}).then(()=>f.scrollIntoView({block:'nearest'}));  // so it's clear it arrived
    save((n,s)=>{n.put(note);for(const {url,...im} of add)s.put(im)});
  };
  el.update=(text,now)=>{  // from another browser
    const words=text!==note.text,pics=now.map(i=>i.id).join()!==images.map(i=>i.id).join();
    if(words){const at=t.selectionStart;note.text=t.value=text;t.setSelectionRange(at,at)}
    if(pics){images.splice(0,images.length,...now);draw()}
    return words||pics;
  };
  el.onclick=e=>{if(e.target===el||e.target===pics)t.focus()};  // the empty part of the page
  draw();el.append(t,pics);return el;
}
const strip=$('notes'),home=$('home');
let cur=null,last=null,undo=null,fresh=false;  // the page on screen; the note last on it; what brings back the last one deleted; fresh: just arrived, so left and right turn pages
const all=()=>[...document.querySelectorAll('article')],empty=el=>!el.note.text.trim()&&!el.images.length,pages=()=>[...strip.children].filter(p=>!p.hidden);
const align=()=>strip.scrollTo({left:cur.offsetLeft,behavior:'instant'});
function go(el,slide=false){
  arrive(el);
  const near=Math.abs(el.offsetLeft-strip.scrollLeft)<strip.clientWidth*1.5&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
  slide&&near?strip.scrollTo({left:el.offsetLeft,behavior:'smooth'}):align();
}
function arrive(el,focus=true){
  cur=el;fresh=true;if(el!==home)last=el;
  for(const p of strip.children)p.inert=p!==el;
  bar();if(focus)rest();
}
function rest(){  // where the keyboard goes on this page
  (cur===home?home.children[Math.max(0,titled().indexOf(last))]:cur?.firstChild)?.focus({preventScroll:true});
}
strip.addEventListener('scrollend',e=>{
  if(e.target!==strip||!strip.clientWidth||!cur)return;
  const el=pages().reduce((a,b)=>Math.abs(b.offsetLeft-strip.scrollLeft)<Math.abs(a.offsetLeft-strip.scrollLeft)?b:a);
  if(el!==cur)arrive(el);
  const left=all().filter(a=>a!==cur&&empty(a));  // empty ones aren't kept
  if(left.length){left.forEach(a=>a.remove());save(n=>left.forEach(a=>n.delete(a.note.id)));bar();align()}
});
const titled=()=>all().filter(a=>!empty(a));
function bar(){  // the titles, and in the corner: which note this is, and delete
  const l=all(),t=titled(),at=l.indexOf(cur),was=home.hidden;
  home.replaceChildren(...t.map(el=>{
    const b=document.createElement('button');b.type='button';b.textContent=el.note.text.trim().split('\n')[0]||'Image';b.onclick=()=>go(el,true);return b;
  }));
  home.hidden=t.length<2&&cur!==home;
  if(home.hidden!==was&&cur?.isConnected)align();
  $('undo').hidden=!undo;$('export').hidden=!!undo||!t.length;$('add').hidden=cur!==home&&empty(cur);
  $('delete').hidden=at<0||empty(cur);
  for(const id of ['prev','at','next'])$(id).hidden=at<0||l.length<2;
  $('at').textContent=`${at+1} of ${l.length}`;$('at').disabled=home.hidden;
  $('prev').disabled=at<1&&home.hidden;$('next').disabled=at===l.length-1;
  $('bar').hidden=[...$('bar').children].every(b=>b.hidden);
}
function step(d){const p=pages(),el=p[p.indexOf(cur)+d];if(el){undo=null;go(el,true)}}
const titles=()=>{undo=null;if(!home.hidden)go(home,true)};
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('at').onclick=titles;
$('add').onclick=()=>{undo=null;add()};
$('export').onclick=()=>exportAll();
$('undo').onclick=()=>undo?.();
$('delete').onclick=()=>{
  const el=cur,{note,images}=el,to=el.nextElementSibling||all()[all().indexOf(el)-1];
  save((n,s)=>{n.delete(note.id);for(const im of images)s.delete(im.id)});
  el.remove();
  undo=()=>{
    undo=null;save((n,s)=>{n.put(note);for(const {url,...im} of images)s.put(im)});
    strip.insertBefore(el,all().find(x=>x.note.at>note.at)||null);go(el);
  };
  to?go(to):add();
};
function add(){
  let el=all().pop();
  if(!el||!empty(el)){el=card({id:crypto.randomUUID(),at:Date.now(),text:''});strip.append(el)}
  go(el);
}
function show(notes){  // what the server has, keeping the pages, the cursor and the scroll that are already right
  const have=new Map(all().map(a=>[a.id,a])),was=all(),blank=cur&&cur!==home&&empty(cur);let changed=false;
  const list=notes.filter(n=>n.text.trim()||n.images.length||n.id===cur?.id).map(({images,...n})=>{
    const el=have.get(n.id);
    if(!el){const c=card(n,images);changed=true;return c}
    if(el.update(n.text,images))changed=true;
    return el;
  });
  if(blank&&!first&&!list.includes(cur))list.push(cur);
  for(const el of was)if(!list.includes(el)){el.remove();changed=true}
  list.forEach((el,k)=>{if(strip.children[k+1]!==el)strip.insertBefore(el,strip.children[k+1]||null)});
  if(!changed&&!first)return;
  list.forEach(a=>fit(a.firstChild));
  if(!last?.isConnected)last=null;
  if(!cur?.isConnected||first&&blank)return list.length?arrive(list.length>1?home:list[0],document.hasFocus()):add();
  const at=[...home.children].indexOf(document.activeElement);
  for(const p of list)p.inert=p!==cur;
  bar();align();if(at>=0)(home.children[at]||home.lastChild)?.focus({preventScroll:true});
}
/* Export: one Markdown file, or a zip of it and the images when there are any. */
async function exportAll(){
  const files=[],text=titled().map(({note,images})=>{
    const [title,...rest]=note.text.trim().split('\n');
    const pics=images.map(({blob})=>{const name=`images/${files.length+1}.${blob.type.split('/')[1]?.replace('jpeg','jpg').replace(/\W.*/,'')||'png'}`;files.push([name,blob]);return `![](${name})`});
    return [`# ${title||'Image'}`,`*${new Date(note.at).toLocaleString([],{dateStyle:'long',timeStyle:'short'})}*`,rest.join('\n').trim(),...pics].filter(Boolean).join('\n\n');
  }).join('\n\n---\n\n')+'\n';
  const d=new Date(),name=`Notes ${d.getFullYear()}-${`${d.getMonth()+1}`.padStart(2,0)}-${`${d.getDate()}`.padStart(2,0)}`,md=new Blob([text],{type:'text/markdown'});
  const a=document.createElement('a');a.href=URL.createObjectURL(files.length?await zip([[name+'.md',md],...files]):md);
  a.download=name+(files.length?'.zip':'.md');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const crc=b=>{let c=-1;for(const x of b){c^=x;for(let k=0;k<8;k++)c=c>>>1^(c&1?0xEDB88320:0)}return ~c>>>0};
async function zip(files){  // stored, not compressed: images already are
  const out=[],dir=[];let at=0,size=0;
  for(const [name,blob] of files){
    const n=new TextEncoder().encode(name),b=new Uint8Array(await blob.arrayBuffer()),h=new DataView(new ArrayBuffer(26));
    [[0,20,2],[2,2048,2],[4,0,2],[6,0,2],[8,33,2],[10,crc(b),4],[14,b.length,4],[18,b.length,4],[22,n.length,2],[24,0,2]].forEach(([o,v,w])=>w===2?h.setUint16(o,v,true):h.setUint32(o,v,true));
    out.push(new Uint8Array([80,75,3,4]),h,n,b);
    const tail=new DataView(new ArrayBuffer(14));tail.setUint32(10,at,true);
    dir.push(new Uint8Array([80,75,1,2,20,0]),h,tail,n);
    at+=30+n.length+b.length;size+=46+n.length;
  }
  const e=new DataView(new ArrayBuffer(18));e.setUint16(4,files.length,true);e.setUint16(6,files.length,true);e.setUint32(8,size,true);e.setUint32(12,at,true);
  return new Blob([...out,...dir,new Uint8Array([80,75,5,6]),e],{type:'application/zip'});
}
setInterval(()=>{if(!document.hidden)sync()},1500);  // changes from other browsers
addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data.home)titles()});
const pictures=d=>[...d.files].filter(f=>f.type.startsWith('image/')&&f.size<=1e8);
const put=f=>{if(cur===home)add();cur?.addImages(f)};
addEventListener('paste',e=>{const f=pictures(e.clipboardData);if(f.length){e.preventDefault();put(f)}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{const f=pictures(e.dataTransfer);if(f.length){e.preventDefault();put(f)}else if(e.dataTransfer.files.length)e.preventDefault()});
addEventListener('resize',()=>{if(cur){all().forEach(a=>fit(a.firstChild));align()}});
addEventListener('pointerdown',()=>{fresh=false});
addEventListener('keydown',e=>{if(e.key.toLowerCase()==='b'&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey){e.preventDefault();if(!e.repeat)parent.postMessage({toggle:true},location.origin)}});
addEventListener('keydown',e=>{  // up and down pick a title; left and right turn pages, except inside text being edited
  if(!cur||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||e.isComposing)return;
  const x={ArrowLeft:-1,ArrowRight:1}[e.key],y={ArrowUp:-1,ArrowDown:1}[e.key],t=document.activeElement;
  if(e.key==='Escape'&&cur!==home){e.preventDefault();return titles()}
  if(cur===home){
    if(y){e.preventDefault();const b=home.children[[...home.children].indexOf(t)+y];b?.focus()}
    if(x===1&&t.parentNode===home){e.preventDefault();t.click()}
    return;
  }
  if(t!==cur.firstChild)return x&&!e.repeat?step(x):undefined;
  const end=x===1?t.value.length:0;
  if(x&&(fresh||t.selectionStart===end&&t.selectionEnd===end)){e.preventDefault();if(!e.repeat)step(x)}
  else if(!x)fresh=false;
});
addEventListener('focus',()=>{sync();if(document.activeElement===document.body)rest()});
sync();
