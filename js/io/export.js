// Exports: JSON with images inside, SVG/PNG/JPG drawn from the live map, PDF through print, Markdown, OPML.
import { h, svg, download } from '../ui/dom.js';
import { FONTS } from '../core/themes.js';
import { radii, boxPath } from '../core/scene.js';
import { nodesToText, assetsUsed } from '../core/model.js';
import { blobToDataUrl } from '../storage/assets.js';

export const baseName = (doc) => doc.title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Mind map';

/** Self-contained copy: every image and attachment in use is embedded. */
export async function toJson(doc, assets) {
  const used = assetsUsed(doc.roots || []), data = {}, keep = {}, missing = [];
  if (doc.backgroundImage) used.add(doc.backgroundImage.asset);
  for (const id of used) {
    const { driveId, ...meta } = doc.assets[id], blob = await assets.blob(doc, id).catch(() => null);
    keep[id] = meta;
    if (blob) data[id] = await blobToDataUrl(blob);
    else missing.push(meta.name);
  }
  return { json: JSON.stringify({ ...doc, assets: keep, assetData: data }, null, 2), missing };
}

const measure = document.createElement('canvas').getContext('2d');
/** Break an element's text into the exact lines the browser laid out. */
function lines(el, at) {
  const cs = getComputedStyle(el), out = [], range = document.createRange(), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = measure.measureText('Hg'), share = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    let pos = 0, cur = null;
    for (const ch of t.data) {
      range.setStart(t, pos);
      range.setEnd(t, (pos += ch.length));
      const r = range.getClientRects()[0];
      if (!r || ch === '\n') continue;
      const mid = r.top + r.height / 2;
      if (!cur || Math.abs(mid - cur.mid) > r.height * 0.4) out.push((cur = { mid, left: r.left, right: r.right, top: r.top, h: r.height, text: '' }));
      cur.text += ch;
      cur.right = Math.max(cur.right, r.right);
      cur.left = Math.min(cur.left, r.left);
    }
  }
  return out.filter((l) => l.text.trim()).map((l) => {
    const p = at(l.left, l.top + l.h * share);
    return svg('text', { x: p.x, y: p.y, 'font-family': cs.fontFamily, 'font-size': parseFloat(cs.fontSize), 'font-weight': cs.fontWeight, 'font-style': cs.fontStyle, fill: cs.color, 'text-decoration': cs.textDecorationLine.includes('line-through') || el.closest('.node').style.textDecoration ? 'line-through' : null, 'xml:space': 'preserve' }, l.text.trimEnd());
  });
}

/** The map as shown (folded branches stay folded) as a standalone SVG element. */
export async function toSvg(ed, assets, { background = true } = {}) {
  const { r, doc } = ed, { scene, styles } = r, { theme } = doc, pad = 40;
  r.world.classList.remove('anim');
  r.showAll();
  const k = r.view.k, o = r.world.getBoundingClientRect(), at = (x, y) => ({ x: Math.round(((x - o.left) / k) * 100) / 100, y: Math.round(((y - o.top) / k) * 100) / 100 });
  const box = (el) => { const b = el.getBoundingClientRect(); return { ...at(b.left, b.top), w: b.width / k, h: b.height / k }; };
  const b = scene.bounds, W = Math.ceil(b.x1 - b.x0 + pad * 2), H = Math.ceil(b.y1 - b.y0 + pad * 2), X = b.x0 - pad, Y = b.y0 - pad;
  const data = new Map();
  const embed = async (id) => {
    if (!data.has(id)) data.set(id, await assets.blob(doc, id).then((x) => x && blobToDataUrl(x)).catch(() => null));
    return data.get(id);
  };
  const root = svg('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${X} ${Y} ${W} ${H}`, width: W, height: H }), defs = svg('defs');
  root.append(svg('title', null, doc.title), defs);
  if (background) {
    if (theme.background2) defs.append(svg('linearGradient', { id: 'bg', x1: 0, y1: 0, x2: 1, y2: 1 }, svg('stop', { offset: 0, 'stop-color': theme.background }), svg('stop', { offset: 1, 'stop-color': theme.background2 })));
    const full = { x: X, y: Y, width: W, height: H };
    root.append(svg('rect', { ...full, fill: theme.background2 ? 'url(#bg)' : theme.background }));
    const img = doc.backgroundImage && (await embed(doc.backgroundImage.asset));
    if (img) root.append(svg('image', { ...full, href: img, opacity: doc.backgroundImage.opacity, preserveAspectRatio: 'xMidYMid slice' }));
    if (theme.pattern !== 'none') {
      const c = theme.patternColor;
      defs.append(svg('pattern', { id: 'pt', width: 24, height: 24, patternUnits: 'userSpaceOnUse' }, theme.pattern === 'dots' ? svg('circle', { cx: 2, cy: 2, r: 1.5, fill: c }) : svg('path', { d: theme.pattern === 'grid' ? 'M24 0H0V24' : 'M0 0H24', fill: 'none', stroke: c, 'stroke-width': 1 })));
      root.append(svg('rect', { ...full, fill: 'url(#pt)' }));
    }
  }
  const shapes = r.svg.cloneNode(true);
  shapes.querySelectorAll('.hit').forEach((x) => x.remove());
  shapes.querySelectorAll('[class], [style]').forEach((x) => {
    const c = x.getAttribute('class') || '';
    if (x.localName === 'text') {
      x.setAttribute('font-family', FONTS[theme.font].css);
      x.setAttribute('font-size', c === 'connector-label' ? 12 : c === 'summary' ? 13 : 12.5);
      x.setAttribute('font-weight', 600);
      if (c === 'connector-label') { x.setAttribute('paint-order', 'stroke'); x.setAttribute('stroke-width', 6); x.setAttribute('stroke-linejoin', 'round'); }
    }
    x.removeAttribute('class');
    x.removeAttribute('style');
  });
  root.append(...shapes.children);

  for (const [id, q] of scene.nodes) {
    const s = styles.get(id).style, el = r.els.get(id), g = svg('g', s.opacity != null ? { opacity: s.opacity } : null);
    const bare = s.shape === 'underline' || s.shape === 'plain', bw = s.border === 'none' ? 0 : s.borderWidth;
    if (bare) {
      if (s.fill !== 'none') g.append(svg('rect', { x: q.x, y: q.y, width: q.w, height: q.h, fill: s.fill }));
      if (s.shape === 'underline') { const w = Math.max(1, s.borderWidth); g.append(svg('path', { d: `M${q.x} ${q.y + q.h - w / 2} h${q.w}`, stroke: s.border === 'none' ? s.branch : s.border, 'stroke-width': w })); }
    } else g.append(svg('path', { d: boxPath(q.x + bw / 2, q.y + bw / 2, q.w - bw, q.h - bw, radii(s.shape, q.w, q.h)), fill: s.fill === 'none' ? theme.background : s.fill, stroke: bw ? s.border : 'none', 'stroke-width': bw }));
    for (const im of el.querySelectorAll('[data-draw="image"]')) {
      const url = await embed(im.dataset.asset), c = box(im);
      if (url) g.append(svg('image', { href: url, x: c.x, y: c.y, width: c.w, height: c.h, preserveAspectRatio: im.closest('.behind') ? 'xMidYMid slice' : 'xMidYMid meet' }));
    }
    for (const p of el.querySelectorAll('[data-draw="picture"]')) {
      const c = box(p), copy = p.cloneNode(true);
      for (const a of ['class', 'data-draw']) copy.removeAttribute(a);
      for (const [a, v] of Object.entries({ x: c.x, y: c.y, width: c.w, height: c.h, color: s.text })) copy.setAttribute(a, v);
      g.append(copy);
    }
    for (const t of el.querySelectorAll('[data-draw="text"], [data-draw="chip"]')) {
      const c = box(t), bg = getComputedStyle(t).backgroundColor;
      if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(bg) && c.w) g.append(svg('rect', { x: c.x, y: c.y, width: c.w, height: c.h, rx: t.dataset.draw === 'chip' ? 4 : 4, fill: bg }));
      g.append(...lines(t, at));
    }
    root.append(g);
  }
  return { el: root, w: W, h: H };
}
export const svgText = (el) => new XMLSerializer().serializeToString(el);

export async function toRaster(s, type = 'image/png', scale = 2) {
  const img = new Image(), url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText(s.el))}`;
  // Browsers refuse very large canvases, so huge maps are scaled to fit.
  const k = Math.min(scale, 12000 / s.w, 12000 / s.h, Math.sqrt(1e8 / (s.w * s.h)));
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('The picture could not be created.')); img.src = url; });
  const c = h('canvas', { width: Math.round(s.w * k), height: Math.round(s.h * k) }), x = c.getContext('2d');
  if (type === 'image/jpeg') { x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('The picture could not be created.'))), type, 0.92));
}
/** One page the size of the map. The user picks "Save as PDF". */
export function printMap(s) {
  const k = Math.min(1, 3000 / Math.max(s.w, s.h)), w = Math.ceil(s.w * k), ht = Math.ceil(s.h * k);
  const style = h('style', null, `@page { size: ${w}px ${ht}px; margin: 0 } @media print { #print svg { width: ${w}px; height: ${ht - 1}px } }`), host = h('div', { id: 'print' }, s.el);
  document.head.append(style);
  document.body.append(host);
  const done = () => { style.remove(); host.remove(); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  print();
}
export const toMarkdown = (doc) => doc.roots.map((r) => `# ${r.text.replace(/\n/g, ' ')}\n\n${r.note ? `${r.note}\n\n` : ''}${nodesToText(r.children, { bullet: '- ', notes: true })}`).join('\n');
export function toOpml(doc) {
  const x = document.implementation.createDocument(null, 'opml'), mk = (t, a = {}) => { const e = x.createElement(t); for (const k in a) if (a[k]) e.setAttribute(k, a[k]); return e; };
  const add = (p, n) => { const e = mk('outline', { text: n.text || ' ', _note: n.note, url: n.link.startsWith('map:') ? '' : n.link }); p.append(e); n.children.forEach((c) => add(e, c)); };
  const head = mk('head'), title = mk('title'), body = mk('body');
  title.textContent = doc.title;
  head.append(title);
  doc.roots.forEach((r) => add(body, r));
  x.documentElement.setAttribute('version', '2.0');
  x.documentElement.append(head, body);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(x)}`;
}

/** kind: png | jpg | svg | pdf | md | opml. JSON goes through toJson. */
export async function exportMap(ed, assets, kind) {
  const { doc } = ed, name = baseName(doc), text = (s, type, ext) => download(new Blob([s], { type }), `${name}.${ext}`);
  if (kind === 'md') return text(toMarkdown(doc), 'text/markdown', 'md');
  if (kind === 'opml') return text(toOpml(doc), 'text/x-opml', 'opml');
  ed.commitEdit();
  const s = await toSvg(ed, assets);
  if (kind === 'svg') return text(svgText(s.el), 'image/svg+xml', 'svg');
  if (kind === 'pdf') return printMap(s);
  download(await toRaster(s, kind === 'jpg' ? 'image/jpeg' : 'image/png'), `${name}.${kind}`);
}
