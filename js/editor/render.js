// Draws a document: HTML nodes over one SVG layer. Only nodes whose look changed are rebuilt.
import { h, svg, clamp, reducedMotion } from '../ui/dom.js';
import { icon, ring } from '../ui/icons.js';
import { resolveStyles, FONTS, isDark } from '../core/themes.js';
import { buildScene, radii } from '../core/scene.js';
import { progressOf, measureOf, countNodes } from '../core/model.js';
import { ensureContrast } from '../core/color.js';

const PADDING = { pill: '7px 16px', leaf: '7px 14px', round: '7px 13px', rect: '7px 13px', underline: '3px 6px', plain: '3px 6px' };
export const MIN_ZOOM = 0.1, MAX_ZOOM = 4;
const picture = (el) => { el.dataset.draw = 'picture'; return el; }; // marks an icon that belongs in exports
const BIG = 200; // above this many topics: no move animation, and off-screen topics leave the page

export class Renderer {
  view = { x: 0, y: 0, k: 1 };
  els = new Map(); sigs = new Map(); sizes = new Map(); paths = new Map();
  scene = null; styles = new Map();

  /** assetUrl(id) resolves to an object URL or null. onView runs after pan or zoom. */
  constructor(viewport, { assetUrl, onView = () => {} }) {
    Object.assign(this, { viewport, assetUrl, onView });
    this.bg = h('div', { class: 'bg-image' });
    this.pattern = h('div', { class: 'bg-pattern' });
    this.edgeLayer = svg('g');
    this.groupLayer = svg('g');
    this.linkLayer = svg('g');
    this.svg = svg('svg', { class: 'edges', 'aria-hidden': 'true' }, this.groupLayer, this.edgeLayer, this.linkLayer);
    this.nodes = h('div', { class: 'nodes' });
    this.world = h('div', { class: 'world' }, this.svg, this.nodes);
    viewport.append(this.bg, this.pattern, this.world);
  }
  reset() {
    this.nodes.replaceChildren();
    this.edgeLayer.replaceChildren();
    for (const m of [this.els, this.sigs, this.sizes, this.paths]) m.clear();
    this.scene = this.culled = null;
  }

  render(doc, { sel = new Set(), primary = null, focus = null, dim = null, editing = null, animate = true, anchor = primary } = {}) {
    const old = this.scene, { theme } = doc;
    this.doc = doc;
    this.styles = resolveStyles(doc);
    this.#background(doc);

    const visible = [];
    const collect = (list) => list.forEach((n) => { visible.push(n); if (!n.collapsed) collect(n.children); });
    collect(focus ? [focus] : doc.roots);
    const live = new Set(visible.map((n) => n.id));
    for (const [id, el] of this.els) if (!live.has(id)) { el.remove(); this.els.delete(id); this.sigs.delete(id); this.sizes.delete(id); }

    const fresh = [];
    for (const n of visible) {
      const e = this.styles.get(n.id), sig = this.#signature(doc, n, e);
      let el = this.els.get(n.id);
      if (!el) {
        el = h('div', { class: 'node', id: `n-${n.id}`, role: 'treeitem', dataset: { id: n.id } });
        this.els.set(n.id, el);
        this.nodes.append(el);
      }
      if (this.sigs.get(n.id) !== sig && editing !== n.id) {
        el.classList.remove('off'); // it has to be on the page to be measured
        this.#build(el, doc, n, e.style);
        this.sigs.set(n.id, sig);
        fresh.push(n.id);
      }
    }
    if (editing && !fresh.includes(editing)) fresh.push(editing);
    for (const id of fresh) {
      const el = this.els.get(id);
      if (el) this.sizes.set(id, { w: el.offsetWidth, h: el.offsetHeight });
    }
    for (const id of fresh) { // corners depend on size, so they come after every measurement is in
      const z = this.sizes.get(id);
      if (z) this.els.get(id).style.borderRadius = radii(this.styles.get(id).style.shape, z.w, z.h).map((v) => `${v}px`).join(' ');
    }

    const scene = this.scene = buildScene(doc, this.styles, (id) => this.sizes.get(id), { focus });
    const a = anchor && old?.nodes.get(anchor), b = anchor && scene.nodes.get(anchor);
    const moving = animate && !!old && visible.length <= BIG && !reducedMotion();
    this.#animate(moving);
    if (a && b) {
      // Hold the edge that faces the parent, so a growing node does not slide.
      const ax = (r) => (r.mode === 'left' ? r.x + r.w : ['right', 'hang', 'rib'].includes(r.mode) ? r.x : r.x + r.w / 2);
      this.view.x += (ax(a) - ax(b)) * this.view.k;
      this.view.y += (a.y + a.h / 2 - b.y - b.h / 2) * this.view.k;
      this.applyView();
    }
    for (const n of visible) {
      const el = this.els.get(n.id), r = scene.nodes.get(n.id), e = this.styles.get(n.id);
      const at = `translate(${r.x}px, ${r.y}px)`;
      if (el.at !== at) el.style.transform = el.at = at;
      const side = { left: 'left', down: 'down', hang: 'down', bone: 'down', rib: 'down' }[r.mode] || (r.mode === 'root' && ['down', 'org', 'fishbone'].includes(doc.layout) ? 'down' : 'right');
      if (el.dataset.side !== side) el.dataset.side = side;
      el.classList.toggle('dim', !!dim && !dim.has(n.id));
      const list = e.parent && !(focus === n) ? e.parent.children : doc.roots;
      const pos = list.indexOf(n) + 1, aria = `${e.depth}/${list.length}/${pos}/${n.children.length > 0}/${n.collapsed}`;
      if (el.aria === aria) continue;
      el.aria = aria;
      el.setAttribute('aria-level', e.depth + 1);
      el.setAttribute('aria-setsize', list.length);
      el.setAttribute('aria-posinset', pos);
      if (n.children.length) el.setAttribute('aria-expanded', String(!n.collapsed));
      else el.removeAttribute('aria-expanded');
    }
    this.mark(sel, primary);
    this.#shapes(scene, theme, dim);
    this.#cull(true);
  }
  /** Update only the selection: no measuring, no layout. */
  mark(sel, primary) {
    for (const [id, el] of this.els) {
      const on = sel.has(id);
      if (el.classList.contains('selected') !== on || !el.hasAttribute('aria-selected')) {
        el.classList.toggle('selected', on);
        el.setAttribute('aria-selected', String(on));
      }
      if (el.classList.contains('primary') !== (id === primary)) el.classList.toggle('primary', id === primary);
    }
    if (primary && this.els.has(primary)) this.viewport.setAttribute('aria-activedescendant', `n-${primary}`);
    else this.viewport.removeAttribute('aria-activedescendant');
  }

  #signature(doc, n, e) {
    return JSON.stringify([e.style, e.depth === 0, n.text, n.icons, n.tags, !!n.note, n.link, n.image, n.attachments.length, n.bookmark, progressOf(n), n.children.length > 0,
      n.collapsed && countNodes({ roots: n.children }), doc.measures.map((m) => measureOf(n, m.id)), doc.measures.map((m) => m.name), doc.theme.glow, doc.theme.background]);
  }
  #build(el, doc, n, s) {
    const lineOnly = s.shape === 'underline' || s.shape === 'plain', glow = doc.theme.glow && s.border !== 'none';
    Object.assign(el.style, {
      background: s.fill === 'none' ? (lineOnly ? 'none' : doc.theme.background) : s.fill, color: s.text, padding: PADDING[s.shape], fontSize: `${s.fontSize}px`, fontWeight: s.weight,
      fontStyle: s.italic ? 'italic' : '', textDecoration: s.strike ? 'line-through' : '', textAlign: s.align, fontFamily: FONTS[s.font].css, opacity: s.opacity ?? '',
      border: lineOnly ? 'none' : s.border === 'none' ? 'none' : `${s.borderWidth}px solid ${s.border}`, borderRadius: '',
      boxShadow: glow ? `0 0 14px ${s.border}66, inset 0 0 8px ${s.border}33` : s.shadow ? '0 1px 2px rgb(0 0 0 / .12), 0 6px 16px -6px rgb(0 0 0 / .28)' : '',
    });
    if (s.shape === 'underline') el.style.borderBottom = `${Math.max(1, s.borderWidth)}px solid ${s.border === 'none' ? s.branch : s.border}`;
    el.style.setProperty('--branch', s.branch);
    el.style.setProperty('--mw', `${s.maxWidth}px`);

    const text = h('span', { class: 'text', dataset: { draw: 'text' } }, n.text);
    const p = progressOf(n), state = p == null ? '' : p >= 100 ? 'Done' : p > 0 ? `${p}% done` : 'To do';
    const main = h('div', { class: 'main' }, p != null && h('button', { type: 'button', class: 'badge state', tabindex: '-1', dataset: { role: 'progress' }, title: state, 'aria-label': state }, picture(ring(p, Math.round(Math.min(20, s.fontSize * 1.1))))), n.icons.length > 0 && h('span', { class: 'stickers', dataset: { draw: 'text' } }, n.icons.join(' ')), text);
    let body = main;
    if (n.image) {
      const { asset, w, h: ih, place } = n.image;
      const img = h('img', { alt: doc.assets[asset]?.name || 'Image', draggable: 'false', dataset: { draw: 'image', asset } });
      this.assetUrl(asset).then((u) => { if (u) img.src = u; else pic.classList.add('missing'); }, () => pic.classList.add('missing'));
      const pic = h('div', { class: 'pic', style: { width: `${w}px`, height: `${ih}px` } }, img, h('span', { class: 'grip', dataset: { role: 'grip' }, 'aria-hidden': 'true' }));
      body = h('div', { class: `with-image ${place}` }, pic, main);
    }
    const chips = [];
    for (const t of n.tags) chips.push(h('span', { class: 'chip-t', dataset: { draw: 'chip' } }, t));
    for (const m of doc.measures) {
      const v = measureOf(n, m.id);
      if (v != null) chips.push(h('span', { class: 'chip-m', dataset: { draw: 'chip' } }, `${m.name}: ${v.toLocaleString()}`));
    }
    const badge = (ic, role, label) => h('button', { type: 'button', class: 'badge', tabindex: '-1', dataset: { role }, title: label, 'aria-label': label }, picture(icon(ic, 14)));
    const badges = [
      n.note && badge('note', 'note', 'Open note'), n.link && badge(n.link.startsWith('map:') ? 'split' : 'link', 'link', n.link.startsWith('map:') ? 'Open linked map' : `Open ${n.link}`),
      n.attachments.length > 0 && badge('clip', 'attachment', `${n.attachments.length} attachment${n.attachments.length > 1 ? 's' : ''}`), n.bookmark && badge('bookmark', 'bookmark', 'Bookmarked'),
    ].filter(Boolean);
    const fold = n.children.length > 0 && h('button', { type: 'button', tabindex: '-1', class: `fold ${n.collapsed ? 'closed' : ''}`, dataset: { role: 'fold' }, 'aria-label': n.collapsed ? 'Expand' : 'Collapse' },
      n.collapsed ? String(countNodes({ roots: n.children })) : icon('fold', 12));
    el.replaceChildren(...[body, (chips.length > 0 || badges.length > 0) && h('div', { class: 'chips' }, chips, badges), fold].filter(Boolean));
  }

  #background(doc) {
    const t = doc.theme, v = this.viewport.style;
    v.setProperty('--canvas', t.background);
    v.setProperty('--canvas2', t.background2 || t.background);
    v.setProperty('--pattern', t.patternColor);
    v.setProperty('--select', ensureContrast(isDark(t) ? '#8aabff' : '#2456e6', t.background, 3));
    this.viewport.dataset.pattern = t.pattern;
    this.viewport.dataset.dark = isDark(t);
    const b = doc.backgroundImage, key = b ? b.asset : '';
    this.bg.style.opacity = b?.opacity ?? 0;
    if (this.bgKey !== key) {
      this.bgKey = key;
      this.bg.style.backgroundImage = '';
      if (b) this.assetUrl(b.asset).then((u) => { if (u && this.bgKey === key) this.bg.style.backgroundImage = `url("${u}")`; }, () => {});
    }
  }
  #shapes(scene, theme, dim) {
    const keep = new Set();
    for (const e of scene.edges) {
      let p = this.paths.get(e.id);
      if (!p) {
        p = svg('path', { class: 'edge' });
        this.paths.set(e.id, p);
        this.edgeLayer.append(p);
      }
      keep.add(e.id);
      const a = { d: e.d, fill: e.fill ? e.color : 'none', stroke: e.fill ? 'none' : e.color, 'stroke-width': e.width, 'stroke-dasharray': e.dash ? '6 5' : 'none' };
      for (const k in a) if (p.getAttribute(k) !== String(a[k])) p.setAttribute(k, a[k]);
      p.style.filter = theme.glow ? `drop-shadow(0 0 4px ${e.color})` : '';
      p.classList.toggle('dim', !!dim && !dim.has(e.id));
    }
    for (const [id, p] of this.paths) if (!keep.has(id)) { p.remove(); this.paths.delete(id); }
    this.groupLayer.replaceChildren(...scene.groups.map((g) => svg('g', null,
      svg('rect', { x: g.x, y: g.y, width: g.w, height: g.h, rx: 14, fill: g.color, 'fill-opacity': 0.1, stroke: g.color, 'stroke-opacity': 0.55, 'stroke-width': 1.5 }),
      g.title && svg('text', { x: g.x + 12, y: g.y + 19, fill: g.text, class: 'group-title' }, g.title))));
    this.linkLayer.replaceChildren(
      ...scene.summaries.map((s) => svg('g', null, svg('path', { d: s.d, fill: 'none', stroke: s.color, 'stroke-width': 2 }), svg('text', { x: s.tx, y: s.ty, fill: s.color, 'text-anchor': s.anchor, class: 'summary' }, s.text))),
      ...scene.connectors.map((c) => svg('g', { class: `connector${dim && !(dim.has(c.from) && dim.has(c.to)) ? ' dim' : ''}`, 'data-connector': c.id },
        svg('path', { d: c.d, class: 'hit' }), svg('path', { d: c.d, fill: 'none', stroke: c.color, 'stroke-width': 2, 'stroke-dasharray': c.dash ? '7 5' : 'none' }),
        svg('path', { d: c.head, fill: 'none', stroke: c.color, 'stroke-width': 2, 'stroke-linecap': 'round' }),
        c.label && svg('text', { x: c.x, y: c.y + 4, 'text-anchor': 'middle', fill: ensureContrast(c.color, theme.background), stroke: theme.background, class: 'connector-label' }, c.label))));
  }
  #animate(on) {
    this.world.classList.toggle('anim', on);
    clearTimeout(this.animT);
    if (on) this.animT = setTimeout(() => this.world.classList.remove('anim'), 240);
  }

  /** Take topics and lines far outside the window off the page. Cheap enough to run while panning. */
  #cull(force = false) {
    if (!this.scene) return;
    const { x, y, k } = this.view, c = this.culled, big = this.els.size > BIG;
    if (!big && !c) return;
    if (!force && c && c.k === k && Math.abs(c.x - x) < 150 && Math.abs(c.y - y) < 150) return;
    this.culled = big ? { x, y, k } : null;
    const m = 400, x0 = (-x - m) / k, y0 = (-y - m) / k, x1 = (this.viewport.clientWidth - x + m) / k, y1 = (this.viewport.clientHeight - y + m) / k;
    const away = (a, b) => big && (Math.max(a.x + a.w, b.x + b.w) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y + a.h, b.y + b.h) < y0 || Math.min(a.y, b.y) > y1);
    for (const [id, r] of this.scene.nodes) {
      const el = this.els.get(id), off = away(r, r), p = this.styles.get(id).parent, path = this.paths.get(id);
      if (el && el.classList.contains('off') !== off) el.classList.toggle('off', off);
      if (path) {
        const gone = away(r, (p && this.scene.nodes.get(p.id)) || r);
        if (path.classList.contains('off') !== gone) path.classList.toggle('off', gone);
      }
    }
  }
  /** Put everything on the page, for export. The next pan or edit trims it again. */
  showAll() {
    this.world.querySelectorAll('.off').forEach((e) => e.classList.remove('off'));
    if (this.culled) this.culled.k = 0;
  }

  // ---------- view ----------
  applyView() {
    const { x, y, k } = this.view;
    this.#cull();
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.pattern.style.setProperty('--px', `${x}px`);
    this.pattern.style.setProperty('--py', `${y}px`);
    this.pattern.style.setProperty('--pk', `${24 * k * (k < 0.5 ? 2 : 1)}px`);
    this.onView(this.view);
  }
  pan(dx, dy) {
    this.view.x += dx; this.view.y += dy;
    this.world.classList.remove('anim');
    // Let the compositor slide the drawing while it moves; repaint sharply once it rests.
    this.world.classList.add('moving');
    clearTimeout(this.moveT);
    this.moveT = setTimeout(() => this.world.classList.remove('moving'), 250);
    this.applyView();
  }
  /** Zoom keeping the given viewport point still. */
  zoomTo(k, cx = this.viewport.clientWidth / 2, cy = this.viewport.clientHeight / 2, animate = false) {
    const v = this.view;
    k = clamp(k, MIN_ZOOM, MAX_ZOOM);
    this.#animate(animate && !reducedMotion());
    v.x = cx - ((cx - v.x) / v.k) * k;
    v.y = cy - ((cy - v.y) / v.k) * k;
    v.k = k;
    this.applyView();
  }
  /** Fit a world rectangle (default: whole map) inside the viewport. */
  fit(b = this.scene.bounds, { max = 1, pad = 60, animate = true } = {}) {
    const W = this.viewport.clientWidth, H = this.viewport.clientHeight, w = b.x1 - b.x0, ht = b.y1 - b.y0;
    const p = Math.min(pad, W * 0.06), k = clamp(Math.min((W - p * 2) / w, (H - p * 2) / ht, max), MIN_ZOOM, MAX_ZOOM);
    this.#animate(animate && !reducedMotion());
    this.view = { k, x: W / 2 - ((b.x0 + b.x1) / 2) * k, y: H / 2 - ((b.y0 + b.y1) / 2) * k };
    this.applyView();
  }
  centerOn(id, animate = true) {
    const r = this.scene.nodes.get(id);
    if (!r) return;
    this.#animate(animate && !reducedMotion());
    this.view.x = this.viewport.clientWidth / 2 - (r.x + r.w / 2) * this.view.k;
    this.view.y = this.viewport.clientHeight / 2 - (r.y + r.h / 2) * this.view.k;
    this.applyView();
  }
  /** Scroll just enough to bring a node into view. */
  reveal(id) {
    const r = this.screenRect(id);
    if (!r) return;
    const m = 60, W = this.viewport.clientWidth, H = this.viewport.clientHeight;
    const dx = r.w + 2 * m > W ? W / 2 - r.x - r.w / 2 : r.x < m ? m - r.x : r.x + r.w > W - m ? W - m - r.x - r.w : 0;
    const dy = r.h + 2 * m > H ? H / 2 - r.y - r.h / 2 : r.y < m ? m - r.y : r.y + r.h > H - m ? H - m - r.y - r.h : 0;
    if (!dx && !dy) return;
    this.#animate(!reducedMotion());
    this.view.x += dx; this.view.y += dy;
    this.applyView();
  }
  /** Node rectangle in viewport pixels. */
  screenRect(id) {
    const r = this.scene?.nodes.get(id), { x, y, k } = this.view;
    return r && { x: r.x * k + x, y: r.y * k + y, w: r.w * k, h: r.h * k };
  }
  toWorld(cx, cy) {
    const b = this.viewport.getBoundingClientRect(), { x, y, k } = this.view;
    return { x: (cx - b.left - x) / k, y: (cy - b.top - y) / k };
  }
}
