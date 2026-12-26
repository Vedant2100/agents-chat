importScripts('rules.js');
allowSites();
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});
chrome.runtime.onInstalled.addListener(({reason})=>{
  if(reason==='install')chrome.tabs.create({url:'setup.html'});
  chrome.contextMenus.removeAll(()=>chrome.contextMenus.create({id:'ask',title:'Ask an agent',contexts:['selection']}));
});
chrome.contextMenus.onClicked.addListener((info,tab)=>{
  const {windowId}=tab,url=info.pageUrl;
  chrome.sidePanel.open({windowId});  // first: it only works straight from the click
  chrome.storage.session.set({ask:{text:info.selectionText.trim(),from:/^https?:/.test(url)?url:'a page',windowId}});
});

// Artifacts and other content the sites show come from addresses of their own, and run code other people may have written.
// So their security policy is kept, less the one line about who may show them. The first try is refused; frames.js asks for a second.
const fixed=new Map();  // page -> the rule being set for it
chrome.webRequest.onHeadersReceived.addListener(d=>{
  const all=d.responseHeaders.filter(h=>h.name.toLowerCase()==='content-security-policy').map(h=>h.value).join(', ');
  const value=all.replace(/(^|[;,])\s*frame-ancestors[^;,]*/gi,'$1');
  if(value===all||/'nonce-/i.test(value))return;  // a policy that changes every time can't be kept, so that page stays refused
  const page=d.url.split(/[?#]/)[0];
  fixed.set(page,(fixed.get(page)||Promise.resolve()).then(()=>keep(page,value)));
},{urls:['https://*.claudeusercontent.com/*','https://*.oaiusercontent.com/*'],types:['sub_frame'],tabId:-1},['responseHeaders']);
async function keep(page,value){
  const regexFilter=`^${page.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}([?#]|$)`;
  const rules=await chrome.declarativeNetRequest.getSessionRules(),old=rules.find(r=>r.condition.regexFilter===regexFilter);
  if(old?.action.responseHeaders[0].value===value)return false;
  await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:old?[old.id]:[],addRules:[{
    id:old?.id||Math.max(1,...rules.map(r=>r.id))+1,
    condition:{tabIds:[-1],resourceTypes:['sub_frame'],regexFilter},
    action:{type:'modifyHeaders',responseHeaders:[{header:'content-security-policy',operation:'set',value}]}
  }]});
  return true;
}
chrome.runtime.onMessage.addListener(({page},from,reply)=>{
  setTimeout(()=>{  // the refusal and this message can arrive in either order
    const f=fixed.get(page);fixed.delete(page);
    f?f.then(reply,()=>reply(false)):reply(false);
  },200);
  return true;
});
