import { h } from './dom.js';
import { safeLink } from '../core/model.js';

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[(.+?)\]\((.+?)\)|(https?:\/\/[^\s)]+)/;
function inline(text) {
  const out = [];
  for (let m; (m = INLINE.exec(text)); text = text.slice(m.index + m[0].length)) {
    if (m.index) out.push(text.slice(0, m.index));
    if (m[1]) out.push(h('strong', null, inline(m[1])));
    else if (m[2]) out.push(h('em', null, inline(m[2])));
    else if (m[3]) out.push(h('code', null, m[3]));
    else {
      const href = safeLink(m[5] || m[6]);
      out.push(href && !href.startsWith('map:') ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, m[4] || m[6]) : m[4] || m[0]);
    }
  }
  return [...out, text];
}
/** Simple Markdown to DOM nodes: headings, lists, quotes, bold, italic, code, links. No HTML passes through. */
export function markdown(src) {
  const out = [];
  let list = null;
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    const li = line.match(/^\s*(?:([-*+])|\d+[.)])\s+(.*)/);
    if (li) {
      const tag = li[1] ? 'ul' : 'ol';
      if (list?.localName !== tag) out.push((list = h(tag)));
      const box = li[2].match(/^\[([ xX])\]\s+(.*)/);
      list.append(h('li', null, box ? [box[1] === ' ' ? '☐ ' : '☑ ', inline(box[2])] : inline(li[2])));
      continue;
    }
    list = null;
    const hd = line.match(/^(#{1,4})\s+(.*)/), q = line.match(/^>\s?(.*)/);
    if (hd) out.push(h(`h${hd[1].length + 2}`, null, inline(hd[2])));
    else if (q) out.push(h('blockquote', null, inline(q[1])));
    else if (line) out.push(h('p', null, inline(line)));
  }
  return out;
}
