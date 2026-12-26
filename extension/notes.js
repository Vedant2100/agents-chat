// Notes, kept on this Mac by the chat server, so every browser shows the same ones. Pages side by side: the titles, then each note, text with any pasted images where they were put. They save as you type.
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
  for(const [k,list] of [[1,images],[0,notes]])for(const x of list){  // images first: the text says where they go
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

// An image has a line of its own in the text, ![](its id), so it stays where it was put. Any the text doesn't mention come after it.
const MARK=/^!\[\]\(([\w-]+)\)$/,words=t=>t.split('\n').filter(l=>!MARK.test(l)).join('\n').trim();
function split(text,images){  // text, image, text, image, text
  const known=new Map(images.map(i=>[i.id,i])),out=[[]];
  for(const l of text.split('\n')){
    const id=l.match(MARK)?.[1],im=known.get(id);
    if(im){out.push(im,[]);known.delete(id)}else if(!id)out.at(-1).push(l);
  }
  const rest=[...known.values()];
  if(rest.length){while(out.at(-1).length&&!out.at(-1).at(-1).trim())out.at(-1).pop()}
  for(const im of rest)out.push(im,[]);
  return out.map(b=>Array.isArray(b)?b.join('\n'):b);
}
function card(note,images=[]){  // note: {id,at,text}
  const el=document.createElement('article');
  el.id=note.id;el.note=note;el.images=images;
  el.fields=()=>[...el.querySelectorAll('textarea')];
  el.whole=()=>[...el.children].map(b=>b.im?`![](${b.im.id})`:b.value).join('\n');
  const field=value=>{
    const t=document.createElement('textarea');
    t.value=value;t.rows=1;t.setAttribute('aria-label','Note');
    t.oninput=()=>{fit(t);fresh=false;undo=null;note.text=el.whole();bar();save(n=>n.put(note))};
    return t;
  };
  const picture=im=>{
    const f=document.createElement('figure'),a=document.createElement('a'),i=new Image(),d=quiet('Remove image',X);
    im.url??=URL.createObjectURL(im.blob);f.im=im;
    a.href=im.url;a.target='_blank';a.title='Open image';i.src=im.url;i.alt='';a.append(i);
    d.onclick=()=>el.remove1(f);
    f.append(a,d);return f;
  };
  const draw=()=>{
    const was=el.fields(),k=was.indexOf(document.activeElement),at=was[k]?.selectionStart;
    el.replaceChildren(...split(note.text,images).map(b=>typeof b==='string'?field(b):picture(b)));
    const all=el.fields(),t=k<0?null:all[Math.min(k,all.length-1)];
    if(all.length===1)all[0].placeholder='Note';
    all.forEach(fit);if(t){t.focus({preventScroll:true});t.setSelectionRange(at,at)}
  };
  el.addImages=files=>{  // where the cursor is, or at the end; writing goes on under them
    const l=el.fields(),t=l.includes(document.activeElement)?document.activeElement:l.at(-1);
    const add=files.map((blob,k)=>({id:crypto.randomUUID(),note:note.id,at:Date.now()+k,blob}));
    const before=t.value.slice(0,t.selectionStart).replace(/\n$/,''),next=field(t.value.slice(t.selectionEnd).replace(/^\n/,''));
    t.value=before;t.placeholder='';
    t.after(...add.flatMap((im,k)=>[...k?[field('')]:[],picture(im)]),next);
    images.push(...add);note.text=el.whole();undo=null;fresh=false;fit(t);fit(next);bar();
    save((n,s)=>{n.put(note);for(const {url,...im} of add)s.put(im)});
    next.focus({preventScroll:true});next.setSelectionRange(0,0);
    const f=next.previousElementSibling;
    f.querySelector('img').decode().catch(()=>{}).then(()=>{f.scrollIntoView({block:'nearest'});next.scrollIntoView({block:'nearest'})});
  };
  el.remove1=f=>{  // the text on either side of the image becomes one again
    const old=note.text=el.whole(),{im}=f,a=f.previousElementSibling,b=f.nextElementSibling,at=a.value.length+(a.value&&b.value?1:0);
    a.value+=(a.value&&b.value?'\n':'')+b.value;f.remove();b.remove();
    images.splice(images.indexOf(im),1);note.text=el.whole();fit(a);if(el.fields().length===1)a.placeholder='Note';
    save((n,s)=>{n.put(note);s.delete(im.id)});
    a.focus();a.setSelectionRange(at,at);
    undo=()=>{
      undo=null;note.text=old;images.push(im);draw();bar();
      const {url,...keep}=im;save((n,s)=>{n.put(note);s.put(keep)});rest();
    };
    bar();
  };
  el.update=(text,now)=>{  // from another browser
    if(text===note.text&&now.map(i=>i.id).sort().join()===images.map(i=>i.id).sort().join())return false;
    note.text=text;images.splice(0,images.length,...now);
    const next=split(text,images),have=[...el.children];
    if(next.length===have.length&&next.every((b,k)=>typeof b==='string'?!have[k].im:have[k].im?.id===b.id))have.forEach((t,k)=>{
      if(t.im||t.value===next[k])return;
      const at=t.selectionStart;t.value=next[k];t.setSelectionRange(at,at);fit(t);
    });else draw();
    return true;
  };
  el.onclick=e=>{  // beside or below the text
    if(e.target!==el)return;
    const l=el.fields();(l.find(t=>t.getBoundingClientRect().bottom>=e.clientY)||l.at(-1)).focus();
  };
  draw();return el;
}
const strip=$('notes'),home=$('home');
let cur=null,last=null,undo=null,fresh=false;  // the page on screen; the note last on it; what brings back the last one deleted; fresh: just arrived, so left and right turn pages
const all=()=>[...document.querySelectorAll('article')],empty=el=>!words(el.note.text)&&!el.images.length,pages=()=>[...strip.children].filter(p=>!p.hidden);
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
  (cur===home?home.children[Math.max(0,titled().indexOf(last))]:cur?.fields().at(-1))?.focus({preventScroll:true});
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
    const b=document.createElement('button');b.type='button';b.textContent=words(el.note.text).split('\n')[0]||'Image';b.onclick=()=>go(el,true);return b;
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
  const list=notes.filter(n=>words(n.text)||n.images.length||n.id===cur?.id).map(({images,...n})=>{
    const el=have.get(n.id);
    if(!el){const c=card(n,images);changed=true;return c}
    if(el.update(n.text,images))changed=true;
    return el;
  });
  if(blank&&!first&&!list.includes(cur))list.push(cur);
  for(const el of was)if(!list.includes(el)){el.remove();changed=true}
  list.forEach((el,k)=>{if(strip.children[k+1]!==el)strip.insertBefore(el,strip.children[k+1]||null)});
  if(!changed&&!first)return;
  list.forEach(a=>a.fields().forEach(fit));
  if(!last?.isConnected)last=null;
  if(!cur?.isConnected||first&&blank)return list.length?arrive(list.length>1?home:list[0],document.hasFocus()):add();
  const at=[...home.children].indexOf(document.activeElement);
  for(const p of list)p.inert=p!==cur;
  bar();align();if(at>=0)(home.children[at]||home.lastChild)?.focus({preventScroll:true});
}
/* Export: one Markdown file, or a zip of it and the images when there are any. */
async function exportAll(){
  const files=[],text=titled().map(el=>{
    const lines=el.whole().trim().split('\n'),title=MARK.test(lines[0])?'Image':lines.shift();
    const body=lines.map(l=>{
      const im=el.images.find(i=>i.id===l.match(MARK)?.[1]);if(!im)return l;
      const name=`images/${files.length+1}.${im.blob.type.split('/')[1]?.replace('jpeg','jpg').replace(/\W.*/,'')||'png'}`;files.push([name,im.blob]);return `\n![](${name})\n`;
    }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
    return [`# ${title}`,`*${new Date(el.note.at).toLocaleString([],{dateStyle:'long',timeStyle:'short'})}*`,body].filter(Boolean).join('\n\n');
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
addEventListener('resize',()=>{if(cur){all().forEach(a=>a.fields().forEach(fit));align()}});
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
  const l=cur.fields(),k=l.indexOf(t);
  if(k<0)return x&&!e.repeat?step(x):undefined;
  const cut={Backspace:-1,Delete:1}[e.key],d=x||y||cut,edge=d&&t.selectionStart===t.selectionEnd&&t.selectionStart===(d===1?t.value.length:0);
  if(edge&&l[k+d]&&!(x&&fresh)){  // past an image, or taking it out
    e.preventDefault();fresh=false;
    if(cut)return cur.remove1(d===1?t.nextElementSibling:t.previousElementSibling);
    const to=l[k+d],at=d===1?0:to.value.length;to.focus();return to.setSelectionRange(at,at);
  }
  if(x&&(fresh||edge)){e.preventDefault();if(!e.repeat)step(x)}
  else if(!x)fresh=false;
});
addEventListener('focus',()=>{sync();if(document.activeElement===document.body)rest()});
sync();
