import { cleanTheme, cleanStyle, defaultTheme } from './themes.js';

export const SCHEMA = 1;
export const LAYOUTS = { balanced: 'Mind map', right: 'Right only', down: 'Top-down', org: 'Org chart', fishbone: 'Fishbone' };
export const IMAGE_PLACES = ['above', 'below', 'left', 'right', 'behind'];
const MAX_NODES = 20000, MAX_DEPTH = 200;

export const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

export function createNode(text = '', props = {}) {
  return {
    id: uid(), text, note: '', link: '', side: null, pos: null, collapsed: false, bookmark: false, image: null, attachments: [],
    icons: [], tags: [], progress: null, measures: {}, group: null, summary: null, style: {}, children: [], ...props,
  };
}
export function createMap({ title = 'Untitled map', theme, layout = 'balanced', roots, ...rest } = {}) {
  const doc = {
    schema: SCHEMA, kind: 'map', id: uid(), title, createdAt: now(), updatedAt: now(), layout, theme: theme ? structuredClone(theme) : defaultTheme(),
    backgroundImage: null, rules: [], measures: [], slides: [], connectors: [], assets: {}, roots: roots || [createNode(title)], ...rest,
  };
  doc.roots.forEach(assignSides);
  return doc;
}

// ---------- reading ----------
/** Depth-first visit. Return false from fn to skip a node's children. */
export function walk(nodes, fn, parent = null, depth = 0, root = null) {
  nodes.forEach((n, i) => {
    if (fn(n, parent, depth, i, root || n) !== false) walk(n.children, fn, n, depth + 1, root || n);
  });
}
/** Map id -> { node, parent, depth, index, root, list } */
export function indexDoc(doc) {
  const m = new Map();
  walk(doc.roots, (node, parent, depth, index, root) => { m.set(node.id, { node, parent, depth, index, root, list: parent ? parent.children : doc.roots }); });
  return m;
}
export const countNodes = (doc) => { let n = 0; walk(doc.roots || [], () => { n++; }); return n; };
export const leaves = (n) => (n.collapsed || !n.children.length ? 1 : n.children.reduce((s, c) => s + leaves(c), 0));
/** Drop ids whose ancestor is also listed; keep document order. */
export function topmost(doc, ids) {
  const set = new Set(ids), out = [];
  walk(doc.roots, (n) => {
    if (!set.has(n.id)) return true;
    out.push(n.id);
    return false;
  });
  return out;
}
/** Progress rolls up: a parent shows the mean of its children that have progress. */
export function progressOf(node) {
  const kids = node.children.map(progressOf).filter((p) => p != null);
  return kids.length ? Math.round(kids.reduce((a, b) => a + b, 0) / kids.length) : node.progress;
}
/** Own value plus all descendants. null when nothing in the branch has a value. */
export function measureOf(node, key) {
  const vals = [node.measures[key], ...node.children.map((c) => measureOf(c, key))].filter((v) => v != null);
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : null;
}

// ---------- tree edits (mutate doc) ----------
/** Give each child of the main topic a side, balancing by size. Sides then stay put. */
export function assignSides(root) {
  let r = 0, l = 0;
  for (const c of root.children) {
    if (c.side === 'left') l += leaves(c);
    else if (c.side === 'right') r += leaves(c);
  }
  const open = root.children.filter((c) => !c.side);
  const fresh = !r && !l && open.length > 2;
  const total = open.reduce((s, c) => s + leaves(c), 0);
  for (const c of open) {
    // A fresh tree fills the right half first, so it reads clockwise.
    c.side = (fresh ? r < total / 2 : r <= l) ? 'right' : 'left';
    if (c.side === 'right') r += leaves(c);
    else l += leaves(c);
  }
}
export function insert(doc, node, parentId, index = Infinity) {
  const list = parentId ? indexDoc(doc).get(parentId).node.children : doc.roots;
  list.splice(Math.min(index, list.length), 0, node);
  return node;
}
export function insertParent(doc, id, node) {
  const e = indexDoc(doc).get(id);
  if (!e) return null;
  e.list[e.index] = node;
  Object.assign(node, { side: e.node.side, pos: e.node.pos });
  Object.assign(e.node, { side: null, pos: null });
  node.children.push(e.node);
  return node;
}
/** Remove nodes. The last remaining root is never removed. Returns ids of the removed tops. */
export function remove(doc, ids) {
  const done = [];
  for (const id of topmost(doc, ids)) {
    const e = indexDoc(doc).get(id);
    if (!e.parent && doc.roots.length === 1) continue;
    e.list.splice(e.index, 1);
    done.push(id);
  }
  prune(doc);
  return done;
}
/** Drop connectors and slides that point at nodes that no longer exist. */
export function prune(doc) {
  const idx = indexDoc(doc);
  doc.connectors = doc.connectors.filter((c) => idx.has(c.from) && idx.has(c.to) && c.from !== c.to);
  doc.slides = doc.slides.filter((id) => idx.has(id));
}
/** Move nodes under parentId (null = new root), before index. Refuses to move a node into itself. */
export function move(doc, ids, parentId, index = Infinity, side = null) {
  const idx = indexDoc(doc), tops = topmost(doc, ids);
  if (!tops.length || (parentId && !idx.has(parentId))) return false;
  for (let p = idx.get(parentId); p; p = p.parent && idx.get(p.parent.id)) if (tops.includes(p.node.id)) return false;
  const target = parentId ? idx.get(parentId).node.children : doc.roots;
  const anchor = target.slice(Math.min(index, target.length)).find((n) => !tops.includes(n.id));
  const nodes = tops.map((id) => {
    const e = indexDoc(doc).get(id);
    e.list.splice(e.index, 1);
    if (parentId) e.node.pos = null;
    e.node.side = side || (e.parent && e.parent.id === parentId ? e.node.side : null);
    return e.node;
  });
  target.splice(anchor ? target.indexOf(anchor) : target.length, 0, ...nodes);
  return true;
}
/** Move one step among siblings (same side of the main topic in a balanced map). */
export function reorder(doc, id, dir) {
  const e = indexDoc(doc).get(id);
  if (!e?.parent) return false;
  const bySide = doc.layout === 'balanced' && e.depth === 1;
  let j = e.index + dir;
  while (bySide && e.list[j] && e.list[j].side !== e.node.side) j += dir;
  if (!e.list[j]) return false;
  e.list.splice(e.index, 1);
  e.list.splice(j, 0, e.node);
  return true;
}
/** Deep copy with fresh ids. */
export function cloneNode(node) {
  const c = structuredClone(node);
  walk([c], (n) => { n.id = uid(); });
  return c;
}
/** Copy a whole document with a new id and new asset ids. Returns { doc, assetMap } (old asset id -> new). */
export function cloneDoc(src, props = {}) {
  const doc = structuredClone(src), assetMap = new Map(), assets = {};
  doc.id = uid();
  doc.createdAt = doc.updatedAt = now();
  for (const [id, a] of Object.entries(doc.assets || {})) {
    const nid = uid();
    assetMap.set(id, nid);
    assets[nid] = { name: a.name, mime: a.mime, size: a.size };
  }
  doc.assets = assets;
  remapAssets(doc.roots || [], assetMap);
  if (doc.backgroundImage) doc.backgroundImage.asset = assetMap.get(doc.backgroundImage.asset);
  return { doc: Object.assign(doc, props), assetMap };
}
/** Point nodes at new asset ids; references missing from the map are dropped. */
export function remapAssets(nodes, map) {
  walk(nodes, (n) => {
    if (n.image) n.image = map.has(n.image.asset) ? { ...n.image, asset: map.get(n.image.asset) } : null;
    n.attachments = n.attachments.filter((a) => map.has(a.asset)).map((a) => ({ ...a, asset: map.get(a.asset) }));
  });
}
export function assetsUsed(nodes) {
  const s = new Set();
  walk(nodes, (n) => {
    if (n.image) s.add(n.image.asset);
    n.attachments.forEach((a) => s.add(a.asset));
  });
  return s;
}

// ---------- templates ----------
export function makeTemplate(doc, title, includeNodes) {
  const { doc: t, assetMap } = cloneDoc(doc, { kind: 'template', title });
  if (!includeNodes) {
    const keep = t.backgroundImage?.asset;
    Object.assign(t, { roots: null, connectors: [], slides: [], measures: [], assets: keep ? { [keep]: t.assets[keep] } : {} });
    for (const [a, b] of assetMap) if (b !== keep) assetMap.delete(a);
  }
  t.theme.name = title;
  return { doc: t, assetMap };
}
/** Apply only the styling of a template (or a bare theme) to a map. */
export function applyStyling(doc, t, keepOverrides = true) {
  doc.theme = cleanTheme(t.theme || t);
  if (t.theme) {
    doc.layout = t.layout;
    doc.rules = structuredClone(t.rules || []);
  }
  if (!keepOverrides) walk(doc.roots, (n) => { n.style = {}; });
}

// ---------- text ----------
/** Indented text, Markdown lists and headings become a tree. */
export function textToNodes(text) {
  const roots = [], stack = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    let indent = [...raw.match(/^\s*/)[0]].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0), t = raw.trim();
    const h = t.match(/^(#{1,6})\s+(.*)/);
    if (h) {
      indent = -100 + h[1].length;
      t = h[2];
    } else t = t.replace(/^([-*+•]|\d+[.)])\s+/, '');
    const node = createNode('');
    const box = t.match(/^\[([ xX])\]\s+(.*)/);
    if (box) {
      node.progress = box[1] === ' ' ? 0 : 100;
      t = box[2];
    }
    node.text = t.replace(/\*\*(.+?)\*\*/g, '$1');
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    (stack.length ? stack.at(-1).node.children : roots).push(node);
    stack.push({ indent, node });
  }
  return roots;
}
export function nodesToText(nodes, { bullet = '', notes = false, depth = 0 } = {}) {
  return nodes.map((n) => {
    const pad = (bullet ? '  ' : '\t').repeat(depth), p = n.children.length ? null : n.progress;
    const check = bullet && p != null ? (p >= 100 ? '[x] ' : '[ ] ') : '';
    let s = pad + bullet + check + n.text.replace(/\n/g, ' ') + '\n';
    if (notes && n.note) s += n.note.split('\n').map((l) => `${pad}  > ${l}\n`).join('');
    return s + nodesToText(n.children, { bullet, notes, depth: depth + 1 });
  }).join('');
}

// ---------- validation: files can come from anyone ----------
const str = (v, max, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v, lo, hi, d = null) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const idOk = (v) => typeof v === 'string' && /^[\w-]{1,100}$/.test(v) && v !== '__proto__';

/** Only web, mail and in-app map links are allowed. Returns '' for anything else. */
export function safeLink(raw) {
  const s = str(raw, 4000).trim();
  if (!s) return '';
  if (/^map:[\w-]{1,100}$/.test(s)) return s;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[\w.-]+:\d+(\/|$)/.test(s);
  const full = hasScheme ? s : /^[^\s@/]+@[^\s@/]+\.\w+$/.test(s) ? `mailto:${s}` : `https://${s}`;
  try {
    const u = new URL(full);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : '';
  } catch { return ''; }
}

/** Parse anything into a valid document, or throw with a readable message. */
export function normalizeDoc(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not a mind map.');
  if (raw.schema > SCHEMA) throw new Error('This file was made by a newer version of the app.');
  const isTemplate = raw.kind === 'template';
  if (!isTemplate && !Array.isArray(raw.roots)) throw new Error('This file is not a mind map.');
  const assets = {};
  for (const [id, a] of Object.entries(raw.assets || {})) {
    if (!idOk(id) || !a) continue;
    assets[id] = { name: str(a.name, 255, 'file'), mime: str(a.mime, 120, 'application/octet-stream'), size: num(a.size, 0, 1e9, 0) };
    if (idOk(a.driveId)) assets[id].driveId = a.driveId;
  }
  const hasAsset = (id) => typeof id === 'string' && Object.hasOwn(assets, id);
  const seen = new Set();
  const node = (n, depth) => {
    if (!n || typeof n !== 'object') n = {};
    if (seen.size >= MAX_NODES || depth > MAX_DEPTH) throw new Error('This map is too large to open.');
    const id = idOk(n.id) && !seen.has(n.id) ? n.id : uid();
    seen.add(id);
    const im = n.image, measures = {}, x = num(n.pos?.x, -1e6, 1e6), y = num(n.pos?.y, -1e6, 1e6);
    for (const [k, v] of Object.entries(n.measures || {})) if (idOk(k) && num(v, -1e15, 1e15) != null) measures[k] = num(v, -1e15, 1e15);
    return createNode(str(n.text, 20000), {
      id, note: str(n.note, 200000), link: safeLink(n.link), side: ['left', 'right'].includes(n.side) ? n.side : null,
      pos: x != null && y != null ? { x, y } : null, collapsed: n.collapsed === true, bookmark: n.bookmark === true,
      image: im && hasAsset(im.asset)
        ? { asset: im.asset, w: num(im.w, 16, 2000, 200), h: num(im.h, 16, 2000, 150), place: IMAGE_PLACES.includes(im.place) ? im.place : 'above' } : null,
      attachments: arr(n.attachments).filter((a) => a && hasAsset(a.asset)).map((a) => ({ asset: a.asset })),
      icons: arr(n.icons).filter((i) => typeof i === 'string').map((i) => i.slice(0, 16)).slice(0, 20),
      tags: arr(n.tags).filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 60)).slice(0, 30),
      progress: num(n.progress, 0, 100), measures,
      group: n.group && typeof n.group === 'object' ? { title: str(n.group.title, 200) } : null,
      summary: typeof n.summary === 'string' ? n.summary.slice(0, 500) : null,
      style: cleanStyle(n.style), children: arr(n.children).map((c) => node(c, depth + 1)),
    });
  };
  const roots = Array.isArray(raw.roots) ? raw.roots.map((r) => node(r, 0)) : null;
  if (roots && !roots.length) roots.push(createNode(str(raw.title, 300, 'Main topic')));
  roots?.forEach(assignSides);
  const bg = raw.backgroundImage;
  const doc = {
    schema: SCHEMA, kind: isTemplate ? 'template' : 'map', id: idOk(raw.id) ? raw.id : uid(), title: str(raw.title, 300).trim() || 'Untitled map',
    createdAt: str(raw.createdAt, 40) || now(), updatedAt: str(raw.updatedAt, 40) || now(),
    layout: typeof raw.layout === 'string' && Object.hasOwn(LAYOUTS, raw.layout) ? raw.layout : 'balanced', theme: cleanTheme(raw.theme),
    backgroundImage: bg && hasAsset(bg.asset) ? { asset: bg.asset, opacity: num(bg.opacity, 0.05, 1, 0.3) } : null,
    rules: arr(raw.rules).filter((r) => r && ['status', 'tag', 'text', 'level', 'sticker'].includes(r.field)).slice(0, 50)
      .map((r) => ({ id: idOk(r.id) ? r.id : uid(), field: r.field, value: str(r.value, 200), style: cleanStyle(r.style) })),
    measures: arr(raw.measures).filter((m) => m && idOk(m.id)).slice(0, 30).map((m) => ({ id: m.id, name: str(m.name, 80, 'Value') })),
    slides: arr(raw.slides).filter(idOk),
    connectors: arr(raw.connectors).filter((c) => c && idOk(c.from) && idOk(c.to)).map((c) => ({
      id: idOk(c.id) ? c.id : uid(), from: c.from, to: c.to, label: str(c.label, 300), dash: c.dash !== false,
      color: typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : null,
    })),
    assets, roots,
  };
  if (roots) prune(doc);
  return doc;
}
