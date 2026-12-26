// The chats fill the sidebar. When their list asks for a site, it opens beside the list and stays loaded.
const SITES={chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/new',muse:'https://muse.ai/'};
const chats=document.getElementById('chats'),home=new URL(chats.src).origin,opened={};
addEventListener('message',e=>{
  if(e.source!==chats.contentWindow||e.origin!==home)return;
  const {site:id,left,focus,mic}=e.data;
  if(mic)return askMic();
  document.body.style.setProperty('--left',`${Number(left)||0}px`);
  if(Object.hasOwn(SITES,id)&&!opened[id]){
    const f=opened[id]=document.createElement('iframe');
    f.className='site';f.title=id;f.allow='microphone; clipboard-write';f.src=SITES[id];document.body.append(f);
  }
  for(const k in opened)opened[k].hidden=k!==id;
  if(focus)(opened[id]||chats).focus();
});
// Browsers don't show the microphone question in a sidebar, so it is asked once in a tab.
async function askMic(){
  const {state}=await navigator.permissions.query({name:'microphone'});
  if(state!=='granted')chrome.tabs.create({url:'mic.html'});
}
