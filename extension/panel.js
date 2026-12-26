// The chats fill the sidebar. When their list asks for a site, it opens beside the list and stays loaded.
const SITES={chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/new',muse:'https://muse.ai/'};
const chats=document.getElementById('chats'),home=new URL(chats.src).origin,opened={},ready=allowSites();
addEventListener('message',e=>{
  if(e.source!==chats.contentWindow||e.origin!==home)return;
  const {site:id,left,focus,mic,again}=e.data;
  if(mic)return setup('#mic');  // browsers don't show the microphone question in a sidebar
  document.body.style.setProperty('--left',`${Number(left)||0}px`);
  if(Object.hasOwn(SITES,id)&&!opened[id]){
    const f=opened[id]=document.createElement('iframe');
    f.className='site';f.title=id;f.allow='microphone; clipboard-write; fullscreen';document.body.append(f);
    ready.finally(()=>f.src=SITES[id]);
  }else if(again&&opened[id])opened[id].src=SITES[id];  // its icon pressed again goes back to its first page
  for(const k in opened)opened[k].hidden=k!==id;
  if(focus)(opened[id]||chats).focus();
});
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
