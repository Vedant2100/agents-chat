// Notes, kept in this browser. Each is text with any pasted images under it, and saves as you type.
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
function fail(e){$('err')?.remove();const p=document.createElement('p');p.id='err';p.setAttribute('role','alert');p.textContent=`Couldn't save: ${e?.message||'storage error'}`;$('notes').after(p)}
const quiet=(label,html)=>{const b=document.createElement('button');b.type='button';b.className='quiet';b.title=label;b.setAttribute('aria-label',label);b.innerHTML=html;return b};
const fit=t=>{t.style.height='';t.style.height=t.scrollHeight+'px'};

function card(note,images=[]){  // note: {id,at,text}
  const el=document.createElement('article'),t=document.createElement('textarea'),pics=document.createElement('div'),x=quiet('Delete note',X);
  el.id=note.id;el.note=note;el.images=images;
  t.value=note.text;t.rows=1;t.placeholder='Note';t.setAttribute('aria-label','Note');
  t.oninput=()=>{note.text=t.value;fit(t);save(n=>n.put(note))};
  pics.className='pics';
  const draw=()=>{
    pics.replaceChildren(...images.map(im=>{
      const f=document.createElement('figure'),a=document.createElement('a'),i=new Image(),d=quiet('Remove image',X);
      im.url??=URL.createObjectURL(im.blob);
      a.href=im.url;a.target='_blank';a.title='Open image';i.src=im.url;i.alt='';a.append(i);
      d.onclick=()=>{images.splice(images.indexOf(im),1);draw();save((n,s)=>s.delete(im.id))};
      f.append(a,d);return f;
    }));
  };
  el.addImages=files=>{
    const add=files.map((blob,k)=>({id:crypto.randomUUID(),note:note.id,at:Date.now()+k,blob}));
    images.push(...add);draw();
    save((n,s)=>{n.put(note);for(const {url,...im} of add)s.put(im)});
  };
  x.onclick=()=>remove(el);
  draw();el.append(t,x,pics);return el;
}
function remove(el){  // leaves Undo in its place until something else is deleted
  const {note,images}=el;
  document.querySelector('.gone')?.remove();
  save((n,s)=>{n.delete(note.id);for(const im of images)s.delete(im.id)});
  if(!note.text.trim()&&!images.length){el.remove();return atLeastOne()}
  const g=document.createElement('div'),b=document.createElement('button');
  g.className='gone';g.append('Note deleted',b);b.type='button';b.className='quiet';b.textContent='Undo';
  b.onclick=()=>{
    save((n,s)=>{n.put(note);for(const {url,...im} of images)s.put(im)});
    const back=card(note,images);g.replaceWith(back);fit(back.firstChild);back.firstChild.focus();
  };
  el.replaceWith(g);b.focus();
}
function add(){
  const last=$('notes').lastElementChild;
  if(last?.note&&!last.note.text.trim()&&!last.images.length)return last.firstChild.focus();  // there is an empty one already
  if(count()>=MOST)return;
  const el=card({id:crypto.randomUUID(),at:Date.now(),text:''});
  $('notes').append(el);fit(el.firstChild);el.firstChild.focus();el.scrollIntoView({block:'nearest'});
}
const MOST=6,count=()=>document.querySelectorAll('article').length;
function atLeastOne(){if(!document.querySelector('article,.gone'))add()}
new MutationObserver(tell).observe($('notes'),{childList:true});
function tell(){parent.postMessage({full:count()>=MOST},location.origin)}  // + is in the list, which this turns off when there is no room
async function load(){
  const [notes,images]=await db('readonly',(n,s)=>[n.getAll(),s.getAll()]).then(r=>r.map(q=>q.result.sort((a,b)=>a.at-b.at)));
  const busy=document.activeElement.closest('article');  // the one being typed in here stays as it is
  $('notes').replaceChildren(...notes.filter(n=>n.text.trim()||images.some(i=>i.note===n.id)||n.id===busy?.id)
    .map(n=>n.id===busy?.id?busy:card(n,images.filter(i=>i.note===n.id))));
  if(busy&&!busy.isConnected)$('notes').append(busy);
  document.querySelectorAll('textarea').forEach(fit);
  if(busy)busy.firstChild.focus();
  atLeastOne();
}
others.onmessage=load;
addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data.note)add()});
const target=e=>e.target.closest?.('article')||[...document.querySelectorAll('article')].pop();
const pictures=d=>[...d.files].filter(f=>f.type.startsWith('image/'));
addEventListener('paste',e=>{const f=pictures(e.clipboardData);if(f.length){e.preventDefault();target(e)?.addImages(f)}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{const f=pictures(e.dataTransfer);if(f.length){e.preventDefault();target(e)?.addImages(f)}else if(e.dataTransfer.files.length)e.preventDefault()});
addEventListener('resize',()=>document.querySelectorAll('textarea').forEach(fit));
addEventListener('keydown',e=>{if(e.key.toLowerCase()==='b'&&(e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey){e.preventDefault();if(!e.repeat)parent.postMessage({toggle:true},location.origin)}});
addEventListener('focus',()=>{if(document.activeElement===document.body)document.querySelector('article:last-of-type textarea')?.focus()});
load().catch(fail);
