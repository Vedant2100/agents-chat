// Notes, kept in this browser. Pages side by side: the titles, then each note, text with any pasted images under it. They save as you type.
const $=id=>document.getElementById(id),X='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const opened=new Promise((ok,no)=>{
  const r=indexedDB.open('notes',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('notes',{keyPath:'id'});r.result.createObjectStore('images',{keyPath:'id'})};
  r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
});
async function db(mode,run){  // run gets the two stores; resolves once everything is written
  const t=(await opened).transaction(['notes','images'],mode),out=run(t.objectStore('notes'),t.objectStore('images'));
  return new Promise((ok,no)=>{t.oncomplete=()=>ok(out);t.onerror=t.onabort=()=>no(t.error)});
}
const others=new BroadcastChannel('notes');  // the sidebar in other windows
const save=run=>db('readwrite',run).then(()=>others.postMessage(1),e=>fail(e));
function fail(e){$('err')?.remove();const p=document.createElement('p');p.id='err';p.setAttribute('role','alert');p.textContent=`Couldn't save: ${e?.message||'storage error'}`;$('notes').before(p)}
const quiet=(label,html)=>{const b=document.createElement('button');b.type='button';b.className='quiet';b.title=label;b.setAttribute('aria-label',label);b.innerHTML=html;return b};
const grows=CSS.supports('field-sizing','content'),fit=t=>{if(!grows){t.style.height='';t.style.height=t.scrollHeight+'px'}};

function card(note,images=[]){  // note: {id,at,text}
  const el=document.createElement('article'),t=document.createElement('textarea'),pics=document.createElement('div');
  el.id=note.id;el.note=note;el.images=images;
  t.value=note.text;t.rows=1;t.placeholder='Note';t.setAttribute('aria-label','Note');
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
    images.push(...add);draw();undo=null;bar();
    save((n,s)=>{n.put(note);for(const {url,...im} of add)s.put(im)});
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
async function load(){
  const [notes,images]=await db('readonly',(n,s)=>[n.getAll(),s.getAll()]).then(r=>r.map(q=>q.result.sort((a,b)=>a.at-b.at)));
  const busy=cur&&cur!==home&&(document.activeElement===cur.firstChild||empty(cur))?cur:null;  // the one being typed in here stays as it is
  const was=cur,top=cur?.scrollTop,seen=last?.id;
  strip.replaceChildren(home,...notes.filter(n=>n.text.trim()||images.some(i=>i.note===n.id)||n.id===busy?.id)
    .map(n=>n.id===busy?.id?busy:card(n,images.filter(i=>i.note===n.id))));
  if(busy&&!busy.isConnected)strip.append(busy);
  const l=all();l.forEach(a=>fit(a.firstChild));last=l.find(a=>a.id===seen)||null;
  const el=busy||was&&was!==home&&l.find(a=>a.id===was.id)||(l.length>1?home:l[0]);
  if(!el)return add();
  const still=fresh;arrive(el,!!busy||document.hasFocus());if(busy)fresh=still;
  align();if(was)el.scrollTop=top;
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
others.onmessage=load;
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data.home)titles()});
const pictures=d=>[...d.files].filter(f=>f.type.startsWith('image/'));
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
addEventListener('focus',()=>{if(document.activeElement===document.body)rest()});
load().catch(fail);
