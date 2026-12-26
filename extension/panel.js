// The chats fill the sidebar. When their list asks for a site, it opens beside the list and stays loaded.
const SITES={chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/new',muse:'https://muse.ai/',notes:'notes.html'};
const chats=document.getElementById('chats'),home=new URL(chats.src).origin,opened={},ready=allowSites();
addEventListener('message',e=>{
  if(e.origin===location.origin&&e.source===opened.notes?.contentWindow)return e.data.toggle&&chats.contentWindow.postMessage({toggle:true},home);  // ⌘B in the notes
  if(e.source!==chats.contentWindow||e.origin!==home)return;
  const {site:id,left,focus,mic,again,reload,ready:up}=e.data;
  if('look' in e.data){localStorage.setItem('look',['light','dark'].includes(e.data.look)?e.data.look:'');return look()}
  if(reload)return refresh(reload);
  if(up){started=true;return ask()}
  if(mic)return setup('#mic');  // browsers don't show the microphone question in a sidebar
  document.body.style.setProperty('--left',`${Number(left)||0}px`);
  if(Object.hasOwn(SITES,id)&&!opened[id]){
    const f=opened[id]=document.createElement('iframe');
    f.className='site';f.title=id;f.allow='microphone; clipboard-write; fullscreen';document.body.append(f);
    ready.finally(()=>f.src=SITES[id]);
  }else if(again&&opened[id])id==='notes'?opened.notes.contentWindow.postMessage({home:true},location.origin):opened[id].src=SITES[id];  // its icon pressed again goes back to its first page
  for(const k in opened)opened[k].hidden=k!==id;
  if(focus)(opened[id]||chats).focus();
});
// Only the site knows which of its pages is open, so frames.js there does the reload. A page that failed to load can't answer: start that one over.
function refresh(id){
  const f=opened[id];if(!f||id==='notes')return;
  const c=new MessageChannel(),t=setTimeout(()=>f.src=SITES[id],600);
  c.port1.onmessage=()=>{clearTimeout(t);c.port1.close()};
  f.contentWindow.postMessage('reload','*',[c.port2]);f.focus();
}
// Text from the right-click menu waits here until the chats are ready for it.
let started=false;
async function ask(){
  if(!started)return;
  const {ask:a}=await chrome.storage.session.get('ask');
  if(!a||a.windowId!==(await chrome.windows.getCurrent()).id)return;
  await chrome.storage.session.remove('ask');
  chats.contentWindow.postMessage({ask:a},home);chats.focus();
}
chrome.storage.session.onChanged.addListener(c=>{if(c.ask?.newValue)ask()});
let tab;  // the setup page, once opened from here
async function setup(at=''){
  const open=tab&&await chrome.tabs.get(tab).catch(()=>null);
  if(!open)return tab=(await chrome.tabs.create({url:'setup.html'+at})).id;
  chrome.tabs.update(tab,{active:true});chrome.tabs.reload(tab);
}
// The chats come from this Mac. Until they are running, say so and keep trying.
const down=document.getElementById('down');
down.querySelector('button').onclick=()=>setup();
(async function wait(){
  try{await fetch(home,{cache:'no-store'})}catch(e){down.hidden=false;chats.hidden=true;return setTimeout(wait,2000)}
  if(!down.hidden){down.hidden=true;chats.hidden=false;chats.src=chats.src}
})();
