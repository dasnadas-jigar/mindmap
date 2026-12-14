// Turns a document plus node sizes into drawable shapes. Used by the editor, thumbnails and export alike.
import { layoutDoc, textWidth } from './layout.js';
import { resolveStyles } from './themes.js';
import { ensureContrast } from './color.js';

const f = (n) => Math.round(n * 10) / 10;
const low = (s) => s.shape === 'underline'; // connectors meet an underlined node on its line

function taper(sx, sy, ex, ey, w0, w1, vertical) {
  const p = (a, b) => (vertical ? `${f(b)} ${f(a)}` : `${f(a)} ${f(b)}`);
  const m = (sx + ex) / 2, a = w0 / 2, b = w1 / 2;
  return `M${p(sx, sy - a)} C${p(m, sy - a)} ${p(m, ey - b)} ${p(ex, ey - b)} L${p(ex, ey + b)} C${p(m, ey + b)} ${p(m, sy + a)} ${p(sx, sy + a)} Z`;
}
function line(type, sx, sy, ex, ey, vertical) {
  const p = (a, b) => (vertical ? `${f(b)} ${f(a)}` : `${f(a)} ${f(b)}`);
  const m = (sx + ex) / 2;
  if (type === 'curve') return `M${p(sx, sy)} C${p(m, sy)} ${p(m, ey)} ${p(ex, ey)}`;
  if (type === 'elbow') {
    const r = Math.min(8, Math.abs(ey - sy) / 2, Math.abs(ex - sx) / 2), dx = Math.sign(ex - sx) * r, dy = Math.sign(ey - sy) * r;
    return `M${p(sx, sy)} L${p(m - dx, sy)} Q${p(m, sy)} ${p(m, sy + dy)} L${p(m, ey - dy)} Q${p(m, ey)} ${p(m + dx, ey)} L${p(ex, ey)}`;
  }
  return `M${p(sx, sy)} L${p(ex, ey)}`;
}

/** The path between a parent rect and a child rect. */
export function edge(conn, p, c, ps, cs, depth) {
  const color = conn.color === 'branch' ? cs.branch : conn.color;
  const base = { color, dash: conn.dash, width: conn.width, fill: false };
  const thick = Math.max(1.2, conn.width * 0.72 ** (depth - 1));
  if (c.mode === 'hang') {
    const x = p.x + 14, y = c.y + (low(cs) ? c.h : c.h / 2), r = 6;
    return { ...base, width: Math.min(conn.width, 2), d: `M${f(x)} ${f(p.y + p.h)} L${f(x)} ${f(y - r)} Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)} L${f(c.x)} ${f(y)}` };
  }
  if (c.mode === 'bone') {
    const y = c.bone.y < c.y ? c.y : c.y + c.h;
    return { ...base, width: Math.max(2, Math.min(conn.width, 4)), d: `M${f(c.x + c.w / 2)} ${f(y)} L${f(c.bone.x)} ${f(c.bone.y)}` };
  }
  if (c.mode === 'rib') return { ...base, width: Math.min(conn.width, 2), d: `M${f(c.bone.x)} ${f(c.bone.y)} L${f(c.x)} ${f(c.bone.y)}` };
  let s, e;
  const vertical = c.mode === 'down';
  if (vertical) {
    s = [p.y + p.h, p.x + p.w / 2];
    e = [c.y, c.x + c.w / 2];
  } else {
    const right = c.mode !== 'left';
    s = [right ? p.x + p.w : p.x, p.y + (low(ps) ? p.h : p.h / 2)];
    e = [right ? c.x : c.x + c.w, c.y + (low(cs) ? c.h : c.h / 2)];
  }
  if (conn.type === 'taper') return { ...base, fill: true, dash: false, d: taper(...s, ...e, thick, Math.max(1.2, thick * 0.45), vertical) };
  return { ...base, width: conn.type === 'curve' ? Math.max(1, conn.width * 0.85 ** (depth - 1)) : conn.width, d: line(conn.type, ...s, ...e, vertical) };
}

/** Point where the segment from the centre of r toward (x, y) leaves r. */
function exit(r, x, y, pad = 4) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, dx = x - cx, dy = y - cy;
  const t = Math.min((r.w / 2 + pad) / (Math.abs(dx) || 1e-6), (r.h / 2 + pad) / (Math.abs(dy) || 1e-6), 1);
  return [cx + dx * t, cy + dy * t];
}
function connectorShape(c, a, b, theme) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2, len = Math.hypot(bx - ax, by - ay) || 1;
  const bend = Math.min(90, len * 0.22), qx = (ax + bx) / 2 - ((by - ay) / len) * bend, qy = (ay + by) / 2 + ((bx - ax) / len) * bend;
  const [x1, y1] = exit(a, qx, qy), [x2, y2] = exit(b, qx, qy, 8);
  const ang = Math.atan2(y2 - qy, x2 - qx), tip = (d) => `${f(x2 - 10 * Math.cos(ang + d))} ${f(y2 - 10 * Math.sin(ang + d))}`;
  return {
    id: c.id, from: c.from, to: c.to, label: c.label, dash: c.dash, color: ensureContrast(c.color || theme.palette.at(-1), theme.background, 3),
    d: `M${f(x1)} ${f(y1)} Q${f(qx)} ${f(qy)} ${f(x2)} ${f(y2)}`, head: `M${tip(0.45)} L${f(x2)} ${f(y2)} L${tip(-0.45)}`,
    x: (x1 + 2 * qx + x2) / 4, y: (y1 + 2 * qy + y2) / 4,
  };
}
function summaryShape(s, color) {
  const g = 8, r = 8;
  if (s.dir === 'down') {
    const y = s.y + s.h + g, m = s.x + s.w / 2, x1 = s.x + s.w;
    return { ...s, color, tx: m, ty: y + r * 2 + 14, anchor: 'middle', d: `M${f(s.x)} ${f(y)} q0 ${r} ${r} ${r} L${f(m - r)} ${f(y + r)} q${r} 0 ${r} ${r} q0 ${-r} ${r} ${-r} L${f(x1 - r)} ${f(y + r)} q${r} 0 ${r} ${-r}` };
  }
  const k = s.dir === 'left' ? -1 : 1, x = k > 0 ? s.x + s.w + g : s.x - g, m = s.y + s.h / 2, y1 = s.y + s.h, q = Math.min(r, s.h / 4);
  return {
    ...s, color, tx: x + k * (2 * q + 6), ty: m + 5, anchor: k > 0 ? 'start' : 'end',
    d: `M${f(x)} ${f(s.y)} q${k * q} 0 ${k * q} ${q} L${f(x + k * q)} ${f(m - q)} q0 ${q} ${k * q} ${q} q${-k * q} 0 ${-k * q} ${q} L${f(x + k * q)} ${f(y1 - q)} q0 ${q} ${-k * q} ${q}`,
  };
}

export function buildScene(doc, styles, size, opts = {}) {
  const { theme } = doc, lay = layoutDoc(doc, size, opts), edges = [], b = { ...lay.bounds };
  for (const s of lay.spines) {
    edges.push({ id: `spine:${s.spine}`, color: ensureContrast(theme.palette[0], theme.background, 2), width: 4, dash: false, fill: false, d: `M${f(s.x)} ${f(s.y)} L${f(s.x + s.w)} ${f(s.y)}` });
  }
  for (const [id, r] of lay.nodes) {
    const e = styles.get(id), p = e.parent && lay.nodes.get(e.parent.id);
    if (p) edges.push({ id, ...edge(theme.connector, p, r, styles.get(e.parent.id).style, e.style, e.depth) });
  }
  const groups = lay.decos.filter((d) => d.deco === 'group').map((d) => {
    const color = styles.get(d.of).style.branch;
    return { ...d, color, text: ensureContrast(color, theme.background) };
  });
  const summaries = lay.decos.filter((d) => d.deco === 'summary').map((d) => summaryShape(d, ensureContrast(styles.get(d.of).style.branch, theme.background)));
  for (const s of summaries) {
    const w = textWidth(s.text) + 8;
    const x = s.anchor === 'start' ? s.tx : s.anchor === 'end' ? s.tx - w : s.tx - w / 2;
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + w); b.y1 = Math.max(b.y1, s.ty + 6);
  }
  const connectors = doc.connectors.filter((c) => lay.nodes.has(c.from) && lay.nodes.has(c.to)).map((c) => connectorShape(c, lay.nodes.get(c.from), lay.nodes.get(c.to), theme));
  for (const c of connectors) {
    const w = textWidth(c.label, 12) / 2 + 8;
    b.x0 = Math.min(b.x0, c.x - w); b.x1 = Math.max(b.x1, c.x + w); b.y0 = Math.min(b.y0, c.y - 12); b.y1 = Math.max(b.y1, c.y + 12);
  }
  return { nodes: lay.nodes, edges, groups, summaries, connectors, bounds: b };
}

/** CSS-style corner radii [tl, tr, br, bl] for a node shape. */
export function radii(shape, w, h) {
  const m = Math.min(w, h) / 2;
  if (shape === 'pill') return Array(4).fill(Math.min(m, 24));
  if (shape === 'round') return Array(4).fill(Math.min(m, 9));
  if (shape === 'leaf') { const r = Math.min(m, 16); return [r, 3, r, 3]; }
  if (shape === 'rect') return Array(4).fill(Math.min(m, 2));
  return [0, 0, 0, 0];
}
export function boxPath(x, y, w, h, [a, b, c, d]) {
  return `M${f(x + a)} ${f(y)} L${f(x + w - b)} ${f(y)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + b)} L${f(x + w)} ${f(y + h - c)} Q${f(x + w)} ${f(y + h)} ${f(x + w - c)} ${f(y + h)} L${f(x + d)} ${f(y + h)} Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - d)} L${f(x)} ${f(y + a)} Q${f(x)} ${f(y)} ${f(x + a)} ${f(y)} Z`;
}

/** Rough node sizes when there is no page to measure, for thumbnails and tests. */
export function estimateSize(styles) {
  return (id) => {
    const { node, style } = styles.get(id), lines = (node.text || ' ').split('\n');
    const wide = Math.max(...lines.map((l) => textWidth(l, style.fontSize))), max = style.maxWidth;
    const rows = lines.reduce((n, l) => n + Math.max(1, Math.ceil(textWidth(l, style.fontSize) / max)), 0);
    let w = Math.min(wide, max) + 28, h = rows * style.fontSize * 1.35 + 14;
    if (node.image && node.image.place !== 'behind') {
      if (node.image.place === 'above' || node.image.place === 'below') { w = Math.max(w, node.image.w + 16); h += node.image.h + 6; } else { w += node.image.w + 8; h = Math.max(h, node.image.h + 12); }
    }
    return { w: Math.max(34, w), h };
  };
}
/** Small picture of a map: { viewBox, shapes } with shapes as plain attributes. */
export function thumbnail(doc, limit = 160) {
  let n = 0;
  const trim = (list, depth) => list.map((x) => ({ ...x, children: x.collapsed || depth > 3 || ++n > limit ? [] : trim(x.children, depth + 1) }));
  const d = { ...doc, roots: trim(doc.roots, 0), connectors: doc.connectors || [] };
  const styles = resolveStyles(d), s = buildScene(d, styles, estimateSize(styles));
  const pad = 30, b = s.bounds;
  const shapes = [
    ...s.groups.map((g) => ({ d: boxPath(g.x, g.y, g.w, g.h, [14, 14, 14, 14]), fill: g.color, 'fill-opacity': 0.12 })),
    ...s.edges.map((e) => (e.fill ? { d: e.d, fill: e.color } : { d: e.d, fill: 'none', stroke: e.color, 'stroke-width': Math.max(2, e.width) })),
  ];
  for (const [id, r] of s.nodes) {
    const { style, node } = styles.get(id), open = style.fill === 'none';
    const lineOnly = style.shape === 'underline' || style.shape === 'plain';
    if (!lineOnly) shapes.push({ d: boxPath(r.x, r.y, r.w, r.h, radii(style.shape, r.w, r.h)), fill: open ? theme(d) : style.fill, stroke: style.border, 'stroke-width': style.borderWidth });
    if (style.shape === 'underline') shapes.push({ d: `M${f(r.x)} ${f(r.y + r.h)} L${f(r.x + r.w)} ${f(r.y + r.h)}`, fill: 'none', stroke: style.border === 'none' ? style.branch : style.border, 'stroke-width': Math.max(2, style.borderWidth) });
    if (node.text) {
      const tw = Math.min(r.w - 24, textWidth(node.text, style.fontSize)), th = style.fontSize * 0.42;
      shapes.push({ d: boxPath(r.x + 12, r.y + r.h / 2 - th / 2, Math.max(6, tw), th, Array(4).fill(th / 2)), fill: style.text, 'fill-opacity': 0.75 });
    }
  }
  return { viewBox: [b.x0 - pad, b.y0 - pad, b.x1 - b.x0 + pad * 2, b.y1 - b.y0 + pad * 2].map(f).join(' '), shapes, theme: doc.theme };
}
const theme = (d) => d.theme.background;
