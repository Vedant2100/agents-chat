// These sites tell browsers not to show them inside another page. This lifts that in the sidebar only:
// tab -1 means "not in a tab", so they stay protected in every tab, from every website.
// Browsers forget it when they close, so both the sidebar and the background set it.
const allowSites=()=>chrome.declarativeNetRequest.updateSessionRules({removeRuleIds:[1],addRules:[{
  id:1,
  condition:{tabIds:[-1],resourceTypes:['sub_frame'],requestDomains:['chatgpt.com','claude.ai','muse.ai']},
  action:{type:'modifyHeaders',responseHeaders:['x-frame-options','content-security-policy'].map(header=>({header,operation:'remove'}))}
}]});
