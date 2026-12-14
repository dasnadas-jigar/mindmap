// Reads maps from other files. Every path ends in normalizeDoc, so nothing unchecked gets in.
import { createMap, createNode, normalizeDoc, textToNodes, uid, walk } from '../core/model.js';

const stem = (name) => name.replace(/\.(mindmap|template)?\.?(json|mup|mm|opml|xml|md|markdown|txt)$/i, '') || 'Imported map';
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : /^#[0-9a-f]{3}$/i.test(c || '') ? '#' + [...c.slice(1).toLowerCase()].map((x) => x + x).join('') : undefined);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));

export function dataUrlToBlob(url) {
  const m = /^data:([\w.+/-]+)?(?:;(?!base64,)[\w=.-]+)*(;base64)?,(.*)$/s.exec(url);
  if (!m) return null;
  const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: m[1] || 'application/octet-stream' });
}
/** One tree becomes the map; several trees become separate main topics. */
function wrap(title, roots, extra) {
  if (!roots.length) throw new Error('No topics were found in this file.');
  return createMap({ title: roots.length === 1 && roots[0].text ? roots[0].text.split('\n')[0].slice(0, 120) : title, roots, ...extra });
}

/** MindMup .mup: nested "ideas" keyed by rank; negative ranks sit on the left. */
export function fromMup(raw, name = '') {
  const ids = new Map(), assets = {}, blobs = new Map();
  const node = (idea, rank, depth) => {
    const a = idea.attr || {}, st = a.style || {}, n = createNode(String(idea.title ?? ''));
    ids.set(String(idea.id), n.id);
    n.collapsed = a.collapsed === true;
    n.note = typeof a.note === 'string' ? a.note : a.note?.text || '';
    if (a.attachment?.content) n.note += (n.note ? '\n\n' : '') + plain(a.attachment.content);
    const url = /https?:\/\/\S+/.exec(n.text)?.[0]; // MindMup keeps links inside the title
    if (url) { n.link = url; if (n.text.trim() !== url) n.text = n.text.replace(url, '').trim(); }
    n.style = clean({ fill: hex(st.background), text: hex(st.text?.color || st.color) });
    if (depth === 1) n.side = rank < 0 ? 'left' : 'right';
    if (a.icon?.url?.startsWith('data:image/')) {
      const blob = dataUrlToBlob(a.icon.url);
      if (blob) {
        const id = uid();
        blobs.set(id, blob);
        assets[id] = { name: 'Image', mime: blob.type, size: blob.size };
        n.image = { asset: id, w: Number(a.icon.width) || 160, h: Number(a.icon.height) || 120, place: { top: 'above', bottom: 'below', left: 'left', right: 'right', center: 'behind' }[a.icon.position] || 'above' };
      }
    }
    n.children = kids(idea, depth + 1);
    return n;
  };
  const kids = (idea, depth) => Object.entries(idea.ideas || {}).map(([k, v]) => [Number(k), v]).sort((x, y) => (x[0] < 0) - (y[0] < 0) || Math.abs(x[0]) - Math.abs(y[0])).map(([rank, v]) => node(v, rank, depth));
  const many = raw.id === 'root' || Number(raw.formatVersion) >= 3;
  const roots = many ? kids(raw, 0) : [node(raw, 1, 0)];
  roots.forEach((r) => { r.side = null; });
  const connectors = (raw.links || []).map((l) => ({ id: uid(), from: ids.get(String(l.ideaIdFrom)), to: ids.get(String(l.ideaIdTo)), label: l.attr?.style?.label || '', dash: l.attr?.style?.lineStyle !== 'solid', color: hex(l.attr?.style?.color) || null })).filter((c) => c.from && c.to);
  return { doc: normalizeDoc(wrap(raw.title || stem(name), roots, { connectors, assets })), blobs };
}
/** Text content of an HTML fragment, with line breaks kept. Nothing is executed or loaded. */
function plain(html) {
  const d = new DOMParser().parseFromString(String(html), 'text/html');
  d.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  d.querySelectorAll('p,div,li,h1,h2,h3,tr').forEach((b) => b.append('\n'));
  return d.body.textContent.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}
const MM_ICONS = { button_ok: '✅', button_cancel: '❌', idea: '💡', help: '❓', yes: '❗', messagebox_warning: '⚠️', bookmark: '⭐', flag: '🚩', 'flag-green': '🟢', 'flag-yellow': '🟡', clock: '⏰', calendar: '📅', attach: '📎', password: '🔒', pencil: '📝', launch: '🚀', ksmiletris: '🙂', 'full-1': '1️⃣', 'full-2': '2️⃣', 'full-3': '3️⃣', 'full-4': '4️⃣', 'full-5': '5️⃣', stop: '🔴', prepare: '🟠', go: '🟢' };

function xml(text) {
  const d = new DOMParser().parseFromString(text, 'text/xml');
  if (d.querySelector('parsererror')) throw new Error('This file is damaged or not valid XML.');
  return d;
}
/** FreeMind and Freeplane .mm */
export function fromMm(text, name) {
  const ids = new Map(), arrows = [];
  const node = (el, depth) => {
    const own = (t) => [...el.children].filter((c) => c.localName === t), rich = (type) => own('richcontent').find((r) => r.getAttribute('TYPE') === type);
    const n = createNode(el.getAttribute('TEXT') ?? (rich('NODE') ? plain(rich('NODE').innerHTML) : ''));
    if (el.id || el.getAttribute('ID')) ids.set(el.getAttribute('ID'), n.id);
    if (rich('NOTE')) n.note = plain(rich('NOTE').innerHTML);
    n.link = /^(https?|mailto):/i.test(el.getAttribute('LINK') || '') ? el.getAttribute('LINK') : '';
    n.collapsed = el.getAttribute('FOLDED') === 'true';
    if (depth === 1) n.side = el.getAttribute('POSITION') === 'left' ? 'left' : 'right';
    const font = own('font')[0];
    n.style = clean({ text: hex(el.getAttribute('COLOR')), fill: hex(el.getAttribute('BACKGROUND_COLOR')), weight: font?.getAttribute('BOLD') === 'true' ? 700 : null, italic: font?.getAttribute('ITALIC') === 'true' ? true : null });
    n.icons = own('icon').map((i) => MM_ICONS[i.getAttribute('BUILTIN')]).filter(Boolean);
    if (own('cloud').length) n.group = { title: '' };
    own('arrowlink').forEach((a) => arrows.push([n.id, a.getAttribute('DESTINATION'), a.getAttribute('MIDDLE_LABEL') || '']));
    n.children = own('node').map((c) => node(c, depth + 1));
    return n;
  };
  const roots = [...xml(text).documentElement.children].filter((c) => c.localName === 'node').map((c) => node(c, 0));
  const connectors = arrows.filter(([, to]) => ids.has(to)).map(([from, to, label]) => ({ id: uid(), from, to: ids.get(to), label, dash: true, color: null }));
  return { doc: normalizeDoc(wrap(stem(name), roots, { connectors })), blobs: new Map() };
}
export function fromOpml(text, name) {
  const node = (el) => createNode(el.getAttribute('text') || el.getAttribute('title') || '', { note: el.getAttribute('_note') || '', link: el.getAttribute('url') || el.getAttribute('htmlUrl') || '', progress: el.getAttribute('_status') === 'checked' ? 100 : null, children: [...el.children].filter((c) => c.localName === 'outline').map(node) });
  const d = xml(text), roots = [...(d.querySelector('body')?.children || [])].filter((c) => c.localName === 'outline').map(node), title = d.querySelector('head > title')?.textContent || stem(name);
  const doc = roots.length > 1 ? createMap({ title, roots: [createNode(title, { children: roots })] }) : wrap(title, roots);
  return { doc: normalizeDoc(doc), blobs: new Map() };
}
/** This app's own files. Embedded images come back as blobs. */
export function fromJson(raw) {
  const doc = normalizeDoc(raw), blobs = new Map();
  for (const [id, url] of Object.entries(raw.assetData || {})) {
    const b = doc.assets[id] && typeof url === 'string' ? dataUrlToBlob(url) : null;
    if (b) { blobs.set(id, b); doc.assets[id] = { name: doc.assets[id].name, mime: b.type, size: b.size }; }
  }
  return { doc, blobs };
}

export async function importFile(file) {
  const name = file.name, ext = name.split('.').pop().toLowerCase(), text = await file.text();
  let out;
  if (ext === 'mm') out = fromMm(text, name);
  else if (ext === 'opml' || ext === 'xml') out = fromOpml(text, name);
  else if (ext === 'json' || ext === 'mup') {
    let raw;
    try { raw = JSON.parse(text); } catch { throw new Error(`"${name}" is damaged or not a JSON file.`); }
    out = raw && (raw.ideas || raw.formatVersion) && !raw.schema ? fromMup(raw, name) : fromJson(raw);
  } else if (['md', 'markdown', 'txt'].includes(ext)) {
    const roots = textToNodes(text);
    const doc = roots.length > 1 ? createMap({ title: stem(name), roots: [createNode(stem(name), { children: roots })] }) : wrap(stem(name), roots);
    out = { doc, blobs: new Map() };
  } else throw new Error(`"${name}" is not a supported map file. Use JSON, MUP, MM, OPML, Markdown or text.`);
  out.doc.id = uid(); // always a new document, never overwrites one that exists
  walk(out.doc.roots || [], (n) => { if (n.link.startsWith('map:') && ext !== 'json') n.link = ''; });
  return out;
}
