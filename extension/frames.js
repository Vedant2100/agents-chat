// In the sidebar, loads an artifact again once the background has cleared the way for it, and reloads the page when asked.
const sidebar=`chrome-extension://${chrome.runtime.id}`;
if(location.ancestorOrigins.length===1&&location.ancestorOrigins[0]===sidebar){
  addEventListener('message',e=>{if(e.origin===sidebar&&e.data==='reload'){e.stopImmediatePropagation();e.ports[0].postMessage(1);location.reload()}},true);
  document.addEventListener('load',async e=>{
    const f=e.target;
    if(f.tagName!=='IFRAME'||!/^https:\/\/[^/]+\.(claude|oai)usercontent\.com\//.test(f.src))return;
    if(await chrome.runtime.sendMessage({page:f.src.split(/[?#]/)[0]}))f.src=f.src;
  },true);
}
