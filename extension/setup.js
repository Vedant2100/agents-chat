// Checks what the sidebar needs, and keeps checking while this page is open.
const HOME='http://127.0.0.1:8764/',$=id=>document.getElementById(id);
const put=(e,text)=>{e.hidden=!text;if(e.textContent!==text)e.textContent=text};
const say=(id,is,status,fix='')=>{$(id).dataset.is=is;put($(id).querySelector('[role=status]'),status);put($(id).querySelector('p'),fix)};
const get=async p=>(await fetch(HOME+p,{cache:'no-store'})).json();
async function chats(){
  let list,note;
  try{({chats:list,note}=await get('api/chats'));list=list.filter(c=>!c.members)}
  catch(e){say('server','bad','Not running','In the agents-chat folder, double-click Start Chats and keep its window open.');say('voice','','Waiting');return say('messages','','Waiting')}
  say('server','ok','Running');
  try{
    const all=await Promise.all(list.map(async c=>({name:c.name,...await get(`c/${c.id}/api/chat`)}))),bad=all.find(c=>!c.ok);
    note?say('messages','bad','No agents',note):bad?say('messages','bad','Needs a fix',bad.error||`${bad.name} wasn't found.`):say('messages','ok','Connected');
  }catch(e){say('messages','bad','No answer')}
  try{
    const {missing,error}=await get('api/voice');  // error: chats started before this existed
    say('voice','',error?'Restart the chats':missing?'Not set up':'Ready',missing?`Optional: ${missing}.`:'');$('voice').querySelector('a').hidden=!missing;
  }catch(e){}
}
const button=$('mic').querySelector('button');
async function mic(){
  try{
    (await navigator.mediaDevices.getUserMedia({audio:true})).getTracks().forEach(t=>t.stop());
    button.hidden=true;say('mic','ok','Allowed');
  }catch(e){
    const {state}=await navigator.permissions.query({name:'microphone'});
    button.hidden=state==='denied';
    if(e.name==='NotFoundError')say('mic','bad','None found');
    else if(state==='granted')say('mic','bad','Blocked by macOS','Turn this browser on in System Settings > Privacy & Security > Microphone, then reopen it.');
    else if(state==='denied')say('mic','bad','Blocked','Click the icon at the left of the address bar, allow the microphone, then reload this page.');
    else say('mic','','');
  }
}
button.onclick=mic;
$('go').onclick=async()=>chrome.sidePanel.open({windowId:(await chrome.windows.getCurrent()).id});
navigator.permissions.query({name:'microphone'}).then(({state})=>{
  // the sidebar sends people here when talking didn't work, so ask straight away
  if(state!=='prompt'||location.hash==='#mic')return mic();
  button.hidden=false;say('mic','','');
});
(async function loop(){await chats();setTimeout(loop,2000)})();
