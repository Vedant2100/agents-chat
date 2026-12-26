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
  $('undo').hidden=!undo;$('delete').hidden=at<0||empty(cur);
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
others.onmessage=load;
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data){if(e.data.note){undo=null;add()}else if(e.data.home)titles()}});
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
