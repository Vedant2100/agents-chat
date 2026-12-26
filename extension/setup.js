// Checks what the sidebar needs, and keeps checking while this page is open.
const HOME='http://127.0.0.1:8764/',$=id=>document.getElementById(id);
const say=(id,is,text)=>{const p=$(id).querySelector('p');$(id).dataset.is=is;if(p.textContent!==text)p.textContent=text};
const get=async p=>(await fetch(HOME+p,{cache:'no-store'})).json();
async function chats(){
  let list;
  try{list=(await get('api/chats')).chats.filter(c=>!c.members)}
  catch(e){say('server','bad','Not running. In the agents-chat folder, double-click Start Chats and keep its window open.');return say('messages','','Waiting for the chats to start.')}
  say('server','ok','Running');
  try{
    const all=await Promise.all(list.map(async c=>({name:c.name,...await get(`c/${c.id}/api/chat`)}))),bad=all.find(c=>!c.ok);
    bad?say('messages','bad',bad.error||`${bad.name} wasn't found in Messages.`):say('messages','ok',`Found ${all.map(c=>c.name).join(', ')}`);
  }catch(e){say('messages','bad','The chats stopped answering.')}
}
const button=$('mic').querySelector('button');
async function mic(){
  try{
    (await navigator.mediaDevices.getUserMedia({audio:true})).getTracks().forEach(t=>t.stop());
    button.hidden=true;say('mic','ok','Allowed');
  }catch(e){
    const {state}=await navigator.permissions.query({name:'microphone'});
    button.hidden=state==='denied';
    say('mic','bad',e.name==='NotFoundError'?'No microphone found.':
      state==='granted'?'macOS is blocking this browser. Turn it on in System Settings > Privacy & Security > Microphone, then reopen the browser.':
      state==='denied'?'Blocked. Click the icon at the left of the address bar, allow the microphone, then reload this page.':'Not allowed yet.');
  }
}
button.onclick=mic;
$('go').onclick=async()=>chrome.sidePanel.open({windowId:(await chrome.windows.getCurrent()).id});
navigator.permissions.query({name:'microphone'}).then(({state})=>{
  // the sidebar sends people here when talking didn't work, so ask straight away
  if(state!=='prompt'||location.hash==='#mic')return mic();
  button.hidden=false;say('mic','','Needed to talk instead of type.');
});
(async function loop(){await chats();setTimeout(loop,2000)})();
