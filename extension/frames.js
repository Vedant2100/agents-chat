// In the sidebar, loads an artifact again once the background has cleared the way for it.
if(location.ancestorOrigins.length===1&&location.ancestorOrigins[0]===`chrome-extension://${chrome.runtime.id}`)document.addEventListener('load',async e=>{
  const f=e.target;
  if(f.tagName!=='IFRAME'||!/^https:\/\/[^/]+\.(claude|oai)usercontent\.com\//.test(f.src))return;
  if(await chrome.runtime.sendMessage({page:f.src.split(/[?#]/)[0]}))f.src=f.src;
},true);
