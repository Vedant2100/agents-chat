// Notes, kept in this browser. Each fills the page: text, with any pasted images under it. They save as you type.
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
  t.oninput=()=>{note.text=t.value;fit(t);undo=null;bar();save(n=>n.put(note))};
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
let cur=null,undo=null;  // the note on the page; what brings back the last one deleted
const all=()=>[...$('notes').children],empty=el=>!el.note.text.trim()&&!el.images.length,page=document.scrollingElement;
function show(el,focus=true){
  if(cur&&cur!==el){
    cur.top=page.scrollTop;cur.classList.remove('on');
    if(cur.isConnected&&empty(cur)){const {id}=cur.note;cur.remove();save(n=>n.delete(id))}  // an empty one isn't kept
  }
  cur=el;el.classList.add('on');fit(el.firstChild);page.scrollTop=el.top||0;bar();
  if(focus)el.firstChild.focus({preventScroll:true});
  try{localStorage.setItem('note',el.note.id)}catch(e){}
}
function bar(){  // in the corner: which note this is, and delete
  const l=all(),at=l.indexOf(cur);
  $('bar').hidden=!undo&&l.length<2&&empty(cur);
  $('undo').hidden=!undo;$('delete').hidden=empty(cur);
  for(const id of ['prev','at','next'])$(id).hidden=l.length<2;
  $('at').textContent=`${at+1} of ${l.length}`;$('prev').disabled=at<1;$('next').disabled=at===l.length-1;
}
const step=d=>{const el=all()[all().indexOf(cur)+d];undo=null;if(el)show(el)};
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('undo').onclick=()=>undo?.();
$('delete').onclick=()=>{
  const el=cur,{note,images}=el,after=el.nextElementSibling,to=after||el.previousElementSibling;
  save((n,s)=>{n.delete(note.id);for(const im of images)s.delete(im.id)});
  el.remove();
  undo=()=>{
    undo=null;save((n,s)=>{n.put(note);for(const {url,...im} of images)s.put(im)});
    $('notes').insertBefore(el,all().find(x=>x.note.at>note.at)||null);show(el);
  };
  to?show(to):add();
};
function add(){
  const last=$('notes').lastElementChild;
  if(last&&empty(last))return show(last);  // there is an empty one already
  const el=card({id:crypto.randomUUID(),at:Date.now(),text:''});
  $('notes').append(el);show(el);
}
async function load(){
  const [notes,images]=await db('readonly',(n,s)=>[n.getAll(),s.getAll()]).then(r=>r.map(q=>q.result.sort((a,b)=>a.at-b.at)));
  const busy=cur&&(document.activeElement===cur.firstChild||empty(cur))?cur:null;  // the one being typed in here stays as it is
  let id=cur?.note.id;try{id??=localStorage.getItem('note')}catch(e){}
  $('notes').replaceChildren(...notes.filter(n=>n.text.trim()||images.some(i=>i.note===n.id)||n.id===busy?.id)
    .map(n=>n.id===busy?.id?busy:card(n,images.filter(i=>i.note===n.id))));
  if(busy&&!busy.isConnected)$('notes').append(busy);
  const el=busy||all().find(x=>x.id===id)||$('notes').lastElementChild,top=page.scrollTop;
  if(!el)return add();
  if(cur?.id===el.id)el.top=top;
  show(el,!!busy||document.hasFocus());
}
others.onmessage=load;
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data.note){undo=null;add()}});
const pictures=d=>[...d.files].filter(f=>f.type.startsWith('image/'));
addEventListener('paste',e=>{const f=pictures(e.clipboardData);if(f.length){e.preventDefault();cur?.addImages(f)}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{const f=pictures(e.dataTransfer);if(f.length){e.preventDefault();cur?.addImages(f)}else if(e.dataTransfer.files.length)e.preventDefault()});
addEventListener('resize',()=>{if(cur)fit(cur.firstChild)});
addEventListener('keydown',e=>{if(e.key.toLowerCase()==='b'&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey){e.preventDefault();if(!e.repeat)parent.postMessage({toggle:true},location.origin)}});
addEventListener('focus',()=>{if(document.activeElement===document.body)cur?.firstChild.focus({preventScroll:true})});
load().catch(fail);
