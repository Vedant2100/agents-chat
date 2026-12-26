// In the sidebar, a site's links to its own pages stay in the sidebar, even ones that ask for a new tab. Others open in a tab.
// ⌘-click still opens a tab, and small sign-in windows still open as windows.
if(location.ancestorOrigins.length===1&&location.ancestorOrigins[0].startsWith('chrome-extension://')){
  const site=location.hostname.split('.').slice(-2).join('.');
  const own=u=>u.protocol==='https:'&&(u.hostname===site||u.hostname.endsWith('.'+site));
  addEventListener('click',e=>{
    const a=e.composedPath().find(n=>n.tagName==='A'&&n.href);
    if(!a||e.button||e.metaKey||e.ctrlKey||e.shiftKey||a.hasAttribute('download')||!/^https?:/.test(a.href))return;
    a.target=own(new URL(a.href))?'_self':'_blank';
  },true);
  const open=window.open;
  window.open=function(url,name,features){
    if(url&&!/width|height|popup/i.test(features||''))try{
      const u=new URL(url,location.href);
      if(own(u)){location.assign(u);return window}
    }catch(e){}
    return open.apply(this,arguments);
  };
}
