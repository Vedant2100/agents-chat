/* Small standalone runtime for these mocks. Supports what they use:
   {{path}} holes, <sc-for>, <sc-if>, on* handlers, ref, and setState. */
(function () {
  const get = (scope, path) => path.trim().split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
  const whole = /^\s*\{\{([^}]+)\}\}\s*$/;
  const fill = (s, scope) => s.replace(/\{\{([^}]+)\}\}/g, (_, p) => { const v = get(scope, p); return v == null ? '' : v; });
  class DCLogic {
    constructor() { this.props = {}; this.state = {}; }
    setState(patch) { const prev = this.state; this.state = Object.assign({}, prev, patch); this._draw(); if (this.componentDidUpdate) this.componentDidUpdate(this.props, prev); }
    forceUpdate() { this.setState({}); }
  }
  function build(node, scope, out) {
    if (node.nodeType === 3) { if (node.data.trim() || node.data === ' ') out.push(document.createTextNode(fill(node.data, scope))); return; }
    if (node.nodeType !== 1) return;
    const tag = node.localName, val = (n) => { const m = whole.exec(node.getAttribute(n) || ''); return m && get(scope, m[1]); };
    const kids = (sc, to) => node.childNodes.forEach((c) => build(c, sc, to));
    if (tag === 'sc-if') { if (val('value')) kids(scope, out); return; }
    if (tag === 'sc-for') { (val('list') || []).forEach((x, i) => kids(Object.assign({}, scope, { [node.getAttribute('as')]: x, $index: i }), out)); return; }
    const el = node.cloneNode(false); el._on = {};
    for (const a of [...node.attributes]) {
      const m = whole.exec(a.value), v = m ? get(scope, m[1]) : fill(a.value, scope);
      if (/^on[a-z]/.test(a.name) && m) { el.removeAttribute(a.name); el._on[a.name === 'onchange' ? 'oninput' : a.name] = v; }
      else if (a.name === 'ref') { el.removeAttribute('ref'); el._ref = v; }
      else if (a.name === 'value' && tag === 'input') { el.setAttribute('value', v); el._value = String(v); }
      else el.setAttribute(a.name, v == null ? '' : v);
    }
    const inner = []; kids(scope, inner); el.append(...inner); out.push(el);
  }
  function wire(el) {
    if (el.nodeType !== 1) return;
    for (const k in el._on || {}) el[k] = el._on[k];
    if (el._value !== undefined && el.value !== el._value) el.value = el._value;
    if (el._ref) el._ref(el);
    el.childNodes.forEach(wire);
  }
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); wire(b); return; }
    if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
    for (const x of [...a.attributes]) if (!b.hasAttribute(x.name)) a.removeAttribute(x.name);
    for (const x of [...b.attributes]) if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value);
    for (const k in a._on || {}) if (!(k in b._on)) a[k] = null;
    a._on = b._on; for (const k in b._on) a[k] = b._on[k];
    a._value = b._value; if (b._value !== undefined && a.value !== b._value) a.value = b._value;
    children(a, [...b.childNodes]);
  }
  function children(a, next) {
    const old = [...a.childNodes];
    next.forEach((n, i) => { if (old[i]) morph(old[i], n); else { a.append(n); wire(n); } });
    old.slice(next.length).forEach((n) => n.remove());
  }
  document.addEventListener('DOMContentLoaded', () => {
    const src = document.querySelector('x-dc'), helmet = src.querySelector('helmet');
    document.head.append(...helmet.children); helmet.remove();
    const code = document.querySelector('script[data-dc-script]').textContent;
    const C = new Function('DCLogic', code + '\nreturn Component;')(DCLogic), root = document.createElement('div');
    const app = new C(); app._draw = () => { const out = []; src.childNodes.forEach((n) => build(n, app.renderVals(), out)); children(root, out); };
    src.replaceWith(root); app._draw(); if (app.componentDidMount) app.componentDidMount();
  });
})();
