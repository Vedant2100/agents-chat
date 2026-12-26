const looks=[...document.styleSheets].flatMap(s=>[...s.cssRules]).filter(r=>r.media?.mediaText.includes('prefers-color-scheme'));
function look(){  // light, dark, or as the Mac is
  let v;try{v=localStorage.getItem('look')}catch(e){}
  document.documentElement.style.colorScheme=v||'';
  for(const r of looks)r.media.mediaText=v?v==='dark'?'all':'not all':'(prefers-color-scheme:dark)';
}
look();addEventListener('storage',look);
