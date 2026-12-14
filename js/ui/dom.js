const SVG = 'http://www.w3.org/2000/svg';

function apply(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (['value', 'checked', 'disabled', 'selected', 'indeterminate', 'textContent', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
}
/** Build an element. Children are text or nodes, never HTML strings. */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  apply(el, props);
  return el;
}
export function svg(tag, props, ...kids) {
  const el = document.createElementNS(SVG, tag);
  apply(el, props);
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}
export const $ = (s, root = document) => root.querySelector(s);
export const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.cancel = () => { clearTimeout(t); t = null; };
  d.pending = () => !!t;
  return d;
}
export function download(blob, name) {
  const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** Open the system file picker. Resolves to an array of files (empty when cancelled). */
export function pickFiles(accept, multiple = false) {
  return new Promise((ok) => {
    const i = h('input', { type: 'file', accept, multiple, hidden: true });
    const done = (f) => { i.remove(); ok([...f]); };
    i.addEventListener('change', () => done(i.files));
    i.addEventListener('cancel', () => done([]));
    document.body.append(i);
    i.click();
  });
}
export function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  for (const [n, u] of [[86400 * 365, 'year'], [86400 * 30, 'month'], [86400 * 7, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']]) {
    if (s >= n) return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.floor(s / n), u);
  }
  return '';
}
export const fileSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
