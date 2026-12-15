// The canvas: document state, selection, editing, pointer and clipboard handling. No app chrome here.
import * as M from '../core/model.js';
import { cleanTheme } from '../core/themes.js';
import { History } from '../core/history.js';
import { Renderer } from './render.js';
import { h, clamp } from '../ui/dom.js';
import { toast, oops } from '../ui/ui.js';
import { isImage } from '../storage/assets.js';

const CLIP = 'application/x-mindmap+json';

export class Editor {
  doc = null; sel = new Set(); primary = null; focus = null; filter = null; editing = null; mode = null;
  history = new History();
  #listeners = {}; #pointers = new Map(); #gesture = null; #clip = null; #lastMerge = null;

  /** assets: Assets service. Set locked = true to allow only panning and zooming. */
  constructor(viewport, assets) {
    this.viewport = viewport;
    this.assets = assets;
    this.r = new Renderer(viewport, { assetUrl: (id) => assets.url(this.doc, id), onView: () => this.emit('view') });
    const on = (t, f, o) => viewport.addEventListener(t, f.bind(this), o);
    on('pointerdown', this.#down);
    on('pointermove', this.#move);
    on('pointerup', this.#up);
    on('pointercancel', this.#up);
    on('dblclick', this.#dbl);
    on('wheel', this.#wheel, { passive: false });
    on('contextmenu', this.#context);
    on('dragover', (e) => { e.preventDefault(); this.#hover(this.#nodeAt(e.clientX, e.clientY)); });
    on('dragleave', () => this.#hover(null));
    on('drop', this.#drop);
    for (const t of ['copy', 'cut', 'paste']) document.addEventListener(t, (e) => this.#clipboard(e));
    new ResizeObserver(() => this.emit('view')).observe(viewport);
  }
  on(type, fn) { (this.#listeners[type] ||= []).push(fn); return this; }
  emit(type, ...a) { (this.#listeners[type] || []).forEach((f) => f(...a)); }

  // ---------- document ----------
  open(doc, view) {
    this.editing = null;
    this.r.reset();
    doc.theme = cleanTheme(doc.theme); // maps saved by older versions may lack newer theme settings, such as levels 4-7
    Object.assign(this, { doc, focus: null, filter: null, mode: null });
    this.history.clear();
    this.sel = new Set([doc.roots[0].id]);
    this.primary = doc.roots[0].id;
    this.render({ animate: false });
    // A position saved in a much wider or narrower window would open on empty space.
    if (view && !(Math.abs((view.w ?? this.viewport.clientWidth) - this.viewport.clientWidth) > 360)) { this.r.view = { x: view.x, y: view.y, k: view.k }; this.r.applyView(); } else {
      this.r.fit(undefined, { animate: false });
      if (this.r.view.k < 0.5) { this.r.view.k = 0.75; this.r.centerOn(this.primary, false); } // start readable, not tiny
    }
    this.emit('open');
    this.emit('select');
  }
  close() {
    this.commitEdit();
    this.doc = null;
    this.r.reset();
  }
  get index() { return M.indexDoc(this.doc); }
  node(id = this.primary) { return this.index.get(id)?.node || null; }
  selected() { const i = this.index; return [...this.sel].map((id) => i.get(id)?.node).filter(Boolean); }
  #snap(label) { return { doc: JSON.stringify(this.doc), sel: [...this.sel], primary: this.primary, label }; }

  /**
   * Run an edit as one undo step. fn changes this.doc; return false to cancel.
   * Edits that share a merge key within a second collapse into one step (sliders, color wells).
   */
  change(label, fn, { merge = null, animate = true, anchor } = {}) {
    this.commitEdit();
    const before = this.#snap(label);
    if (fn(this.doc) === false) return false;
    this.doc.roots.forEach(M.assignSides);
    const same = merge && this.#lastMerge?.key === merge && Date.now() - this.#lastMerge.at < 1000;
    if (!same) this.history.push(before);
    this.#lastMerge = merge && { key: merge, at: Date.now() };
    this.#changed(animate && !merge, anchor);
    return true;
  }
  /** anchor: the node that should stay still on screen; the selected one unless told otherwise. */
  #changed(animate = true, anchor = undefined) {
    this.doc.updatedAt = new Date().toISOString();
    this.#tidySelection();
    this.render(anchor ? { animate, anchor } : { animate });
    this.emit('change');
    this.emit('select');
  }
  #tidySelection() {
    const i = this.index;
    if (this.focus && !i.has(this.focus)) this.focus = null;
    const shown = this.#shown();
    this.sel = new Set([...this.sel].filter((id) => shown.has(id)));
    if (!this.sel.has(this.primary)) this.primary = [...this.sel].at(-1) || null;
  }
  #shown() {
    const s = new Set(), i = this.index;
    M.walk(this.focus ? [i.get(this.focus).node] : this.doc.roots, (n) => { s.add(n.id); return !n.collapsed; });
    return s;
  }
  undo() { this.#travel('undo'); }
  redo() { this.#travel('redo'); }
  #travel(dir) {
    this.commitEdit();
    const e = this.history[dir](this.#snap());
    if (!e) return toast(dir === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.', { ms: 1800 });
    this.doc = JSON.parse(e.doc);
    this.sel = new Set(e.sel);
    this.primary = e.primary;
    this.#lastMerge = null;
    this.#changed();
    if (!this.primary) this.select([this.doc.roots[0].id]);
  }
  render(opts = {}) {
    if (!this.doc) return;
    this.r.render(this.doc, { sel: this.sel, primary: this.primary, focus: this.focus ? this.node(this.focus) : null, dim: this.filter, editing: this.editing?.id, ...opts });
    this.emit('view');
  }

  // ---------- selection ----------
  select(ids, primary = ids.at(-1), { reveal = true, center = false } = {}) {
    this.commitEdit();
    this.sel = new Set(ids);
    this.primary = primary || null;
    this.r.mark(this.sel, this.primary);
    this.emit('view');
    if (primary && center) this.r.centerOn(primary);
    else if (primary && reveal) this.r.reveal(primary);
    this.emit('select');
  }
  /** Select a node wherever it is: opens folded parents and leaves focus mode if needed. */
  goTo(id) {
    const i = this.index, path = [];
    if (!i.has(id)) return;
    for (let e = i.get(id); e?.parent; e = i.get(e.parent.id)) path.push(e.parent);
    if (this.focus && this.focus !== id && !path.some((n) => n.id === this.focus)) this.setFocus(null);
    if (path.some((n) => n.collapsed)) this.change('Expand', () => { path.forEach((n) => { n.collapsed = false; }); });
    this.select([id], id, { center: true });
  }
  toggleSelect(id) {
    const s = new Set(this.sel);
    if (s.has(id) && s.size > 1) s.delete(id);
    else s.add(id);
    this.select([...s], s.has(id) ? id : [...s].at(-1), { reveal: false });
  }
  /** Move the selection by position on screen, preferring the tree's own links. */
  go(dir, extend = false) {
    const nodes = this.r.scene.nodes, from = nodes.get(this.primary);
    if (!from) return this.select([this.focus || this.doc.roots[0].id]);
    const e = this.index.get(this.primary), c = (r) => [r.x + r.w / 2, r.y + r.h / 2], [x, y] = c(from);
    const horizontal = dir === 'left' || dir === 'right', sign = dir === 'left' || dir === 'up' ? -1 : 1;
    const score = (id, cone) => {
      const [a, b] = c(nodes.get(id)), along = (horizontal ? a - x : b - y) * sign, off = Math.abs(horizontal ? b - y : a - x);
      return along <= 1 || off > along * cone ? Infinity : along + off * 2.2;
    };
    const best = (ids, cone = Infinity) => ids.filter((id) => id !== this.primary && nodes.has(id)).map((id) => [score(id, cone), id]).sort((p, q) => p[0] - q[0]).find((p) => p[0] < Infinity)?.[1];
    const family = [e.parent?.id, ...e.node.children.map((n) => n.id)].filter(Boolean);
    const vertical = ['down', 'org'].includes(this.doc.layout);
    const idx = this.index, level = [...nodes.keys()].filter((id) => idx.get(id).depth === e.depth && Math.sign(nodes.get(id).x - nodes.get(e.root.id)?.x || 0) === Math.sign(from.x - nodes.get(e.root.id)?.x || 0));
    const next = (horizontal !== vertical && best(family)) || (horizontal === vertical && best(level)) || best([...nodes.keys()], 1.5);
    if (!next) return;
    this.select(extend ? [...this.sel, next] : [next], next);
  }
  selectWhere(fn) {
    const ids = [];
    const i = this.index;
    for (const id of this.r.scene.nodes.keys()) if (fn(i.get(id))) ids.push(id);
    if (ids.length) this.select(ids, ids.includes(this.primary) ? this.primary : ids[0], { reveal: false });
  }
  setFocus(id) {
    this.commitEdit();
    this.focus = id;
    if (id) { this.sel = new Set([id]); this.primary = id; }
    this.render({ animate: false });
    this.r.fit();
    this.emit('focus');
    this.emit('select');
  }
  /** ids: Set of nodes to keep bright, or null to clear. */
  setFilter(ids) { this.filter = ids; this.render({ animate: false }); }

  // ---------- tree commands ----------
  /** Add a node and start typing in it. where: child | sibling | above | parent | root */
  add(where, { text = '', props = {}, edit = true, pos = null } = {}) {
    this.commitEdit();
    const e = this.index.get(this.primary);
    if (!e && where !== 'root') return;
    if (where !== 'root' && where !== 'child' && (!e.parent || e.node.id === this.focus)) {
      if (where === 'parent') return toast('The main node cannot have a parent.', { ms: 2500 });
      where = 'child';
    }
    const n = M.createNode(text, props);
    this.change('Add node', (d) => {
      if (where === 'child') { e.node.collapsed = false; M.insert(d, n, e.node.id); }
      else if (where === 'sibling') { n.side = e.node.side; M.insert(d, n, e.parent.id, e.index + 1); }
      else if (where === 'above') { n.side = e.node.side; M.insert(d, n, e.parent.id, e.index); }
      else if (where === 'parent') M.insertParent(d, e.node.id, n);
      else { n.pos = pos; M.insert(d, n, null); }
      this.sel = new Set([n.id]);
      this.primary = n.id;
    });
    this.r.reveal(n.id);
    if (edit) this.startEdit(n.id, { isNew: true });
    return n;
  }
  removeSelected() {
    const tops = M.topmost(this.doc, this.sel), i = this.index;
    if (!tops.length) return;
    const first = i.get(tops[0]);
    const next = first.list.slice(first.index + 1).find((n) => !tops.includes(n.id)) || first.list.slice(0, first.index).reverse().find((n) => !tops.includes(n.id)) || first.parent;
    const count = M.countNodes({ roots: tops.map((id) => i.get(id).node) });
    if (tops.length === 1 && !first.parent && this.doc.roots.length === 1) return toast('The main node stays. Press Space to edit it.', { ms: 3000 });
    this.change('Delete', (d) => {
      if (!M.remove(d, tops).length) return false;
      this.primary = next?.id || d.roots[0].id;
      this.sel = new Set([this.primary]);
    });
    toast(`Deleted ${count} node${count > 1 ? 's' : ''}.`, { action: { label: 'Undo', run: () => { this.undo(); this.viewport.focus(); } }, ms: 5000 });
  }
  /** Set the same value on every selected node. */
  patch(label, fn, opts) { if (this.sel.size) return this.change(label, () => this.selected().forEach(fn), opts); }
  style(props, label = 'Style', merge = null) {
    this.patch(label, (n) => {
      n.style = { ...n.style, ...props };
      for (const k in n.style) if (n.style[k] == null) delete n.style[k];
    }, { merge });
  }
  fold(ids, collapsed) {
    const i = this.index, list = ids.map((id) => i.get(id)?.node).filter((n) => n?.children.length);
    if (!list.length) return;
    const to = collapsed ?? !list[0].collapsed;
    this.change(to ? 'Collapse' : 'Expand', () => list.forEach((n) => { n.collapsed = to; }));
  }
  /** Show or hide one more level below the selected node. */
  foldLevel(show) {
    const n = this.node();
    if (!n) return;
    let edge = [n];
    if (show) {
      while (edge.length && !edge.some((x) => x.collapsed && x.children.length)) edge = edge.flatMap((x) => x.children);
      if (edge.length) this.change('Expand level', () => edge.forEach((x) => { if (x.collapsed) { x.collapsed = false; x.children.forEach((c) => { if (c.children.length) c.collapsed = true; }); } }));
    } else {
      let last = null;
      while (edge.length) { if (edge.some((x) => !x.collapsed && x.children.length)) last = edge; edge = edge.flatMap((x) => (x.collapsed ? [] : x.children)); }
      if (last) this.change('Collapse level', () => last.forEach((x) => { if (x.children.length) x.collapsed = true; }));
    }
  }
  foldAll(depth) { this.change('Show levels', (d) => M.walk(d.roots, (n, p, k) => { n.collapsed = n.children.length > 0 && k >= depth; })); }
  reorder(dir) { const id = this.primary; if (id) this.change('Reorder', (d) => M.reorder(d, id, dir)); }
  detach() {
    const e = this.index.get(this.primary), r = e?.parent && this.r.scene.nodes.get(this.primary);
    if (!r) return toast('This node is already separate.', { ms: 2500 });
    this.change('Detach', (d) => { M.move(d, [e.node.id], null); e.node.pos = { x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) + 40 }; });
  }
  moveTo(ids, parentId) {
    if (!this.change('Move', (d) => { if (!M.move(d, ids, parentId)) return false; const p = this.node(parentId); if (p) p.collapsed = false; }, { anchor: parentId })) return toast('A node cannot be moved into its own branch.');
    this.r.reveal(this.primary);
  }
  flipSide() {
    const i = this.index;
    this.change('Switch side', () => {
      const list = this.selected().filter((n) => i.get(n.id).depth === 1);
      if (!list.length) { toast('Select a first-level node to switch its side.'); return false; }
      list.forEach((n) => { n.side = n.side === 'left' ? 'right' : 'left'; });
    }, { anchor: i.get(this.primary)?.root.id });
  }
  connect(from, to) {
    if (from === to) return;
    this.change('Connect', (d) => { d.connectors.push({ id: M.uid(), from, to, label: '', dash: true, color: null }); });
    const id = this.doc.connectors.at(-1).id;
    toast('Connected.', { action: { label: 'Add label', run: () => this.emit('connector', id) }, ms: 5000 });
  }
  startConnect() {
    if (this.sel.size === 2) return this.connect(...this.sel);
    if (!this.primary) return;
    this.mode = { type: 'connect', from: this.primary };
    this.viewport.classList.add('connecting');
    this.emit('mode');
  }
  endMode() {
    if (!this.mode) return false;
    this.mode = null;
    this.viewport.classList.remove('connecting');
    this.emit('mode');
    return true;
  }

  // ---------- text editing ----------
  startEdit(id = this.primary, { isNew = false } = {}) {
    if (!id || !this.r.els.has(id)) return;
    this.commitEdit();
    if (this.sel.size !== 1 || this.primary !== id) this.select([id]);
    const el = this.r.els.get(id), text = el.querySelector('.text');
    this.editing = { id, isNew, text, before: this.node(id).text };
    el.classList.add('editing');
    text.contentEditable = 'plaintext-only';
    if (text.contentEditable !== 'plaintext-only') text.contentEditable = 'true';
    text.setAttribute('role', 'textbox');
    text.setAttribute('aria-label', 'Node text');
    text.spellcheck = true;
    text.oninput = () => this.render({ animate: false });
    text.onblur = () => this.commitEdit();
    text.onkeydown = (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.commitEdit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.commitEdit(true); }
      else if (e.key === 'Tab') { e.preventDefault(); if (this.commitEdit() !== 'dropped') this.add('child'); }
    };
    text.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(text);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    this.emit('view');
  }
  commitEdit(cancel = false) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    const value = cancel ? ed.before : ed.text.innerText.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n$/, '').trim();
    ed.text.onblur = ed.text.oninput = ed.text.onkeydown = null;
    this.r.els.get(ed.id)?.classList.remove('editing');
    this.r.sigs.delete(ed.id);
    const node = this.node(ed.id);
    let result = 'kept';
    if (ed.isNew && !value) { // an empty new node never existed
      const back = this.history.past.pop();
      this.doc = JSON.parse(back.doc);
      this.sel = new Set(back.sel);
      this.primary = back.primary;
      this.#changed(false);
      result = 'dropped';
    } else if (value !== ed.before) {
      if (!ed.isNew) this.history.push(this.#snap('Edit text'));
      node.text = value;
      this.#changed(false);
    } else this.render({ animate: false });
    if (this.viewport.contains(document.activeElement) || document.activeElement === document.body) this.viewport.focus({ preventScroll: true });
    return result;
  }

  // ---------- images and files ----------
  /** Images become the node's picture (or a new child when it already has one); other files are attached. */
  async addFiles(files, id = this.primary) {
    const doc = this.doc;
    for (const f of files) {
      try {
        const a = await this.assets.add(doc, f);
        if (this.doc?.id !== doc.id) return;
        this.change(isImage(f) ? 'Add image' : 'Attach file', (d) => {
          const e = this.index.get(id) || this.index.get(d.roots[0].id);
          d.assets[a.id] = a.meta;
          if (!isImage(f)) { e.node.attachments.push({ asset: a.id }); return; }
          const k = Math.min(1, 240 / a.w, 240 / a.h), image = { asset: a.id, w: Math.max(16, Math.round(a.w * k)), h: Math.max(16, Math.round(a.h * k)), place: 'above' };
          if (e.node.image) { e.node.collapsed = false; M.insert(d, M.createNode('', { image }), e.node.id); } else e.node.image = image;
        });
      } catch (e) { oops(e); }
    }
    this.r.reveal(id);
  }
  #resizeImage(e, id) {
    const n = this.node(id), im = { ...n.image }, start = e.clientX, k = this.r.view.k, ratio = im.h / im.w, el = this.r.els.get(id).querySelector('.pic');
    this.#gesture = {
      move: (ev) => {
        const w = clamp(Math.round(im.w + (ev.clientX - start) / k), 24, 1200);
        Object.assign(this.#gesture, { w, h: Math.round(w * ratio) });
        el.style.width = `${w}px`;
        el.style.height = `${Math.round(w * ratio)}px`;
      },
      up: () => { const g = this.#gesture; if (g.w) this.change('Resize image', () => { this.node(id).image = { ...im, w: g.w, h: g.h }; }, { animate: false }); },
    };
  }

  // ---------- clipboard ----------
  #payload() {
    const i = this.index, nodes = M.topmost(this.doc, this.sel).map((id) => i.get(id).node);
    const assets = {};
    for (const id of M.assetsUsed(nodes)) assets[id] = this.doc.assets[id];
    return { text: M.nodesToText(nodes).trimEnd(), data: { docId: this.doc.id, nodes: structuredClone(nodes), assets } };
  }
  copy() {
    const p = this.#payload();
    this.#clip = p;
    navigator.clipboard?.writeText(p.text).catch(() => {});
    toast(`Copied ${this.sel.size} node${this.sel.size > 1 ? 's' : ''}.`, { ms: 1800 });
  }
  cut() { this.copy(); this.removeSelected(); }
  duplicate() { const id = M.topmost(this.doc, this.sel)[0], e = this.index.get(id); if (e) this.#pasteNodes(this.#payload().data, e.parent?.id ?? null, e.index + 1); }
  /** Toolbar paste. The keyboard goes through the browser's own paste event, which can also carry images. */
  async paste() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return this.addFiles([new File([await item.getType(type)], 'Pasted image.png', { type })]);
      }
      this.pasteText(await navigator.clipboard.readText());
    } catch {
      if (this.#clip) this.#pasteNodes(this.#clip.data, this.primary);
      else toast('Your browser did not allow reading the clipboard. Use Ctrl+V instead.');
    }
  }
  pasteText(text) {
    if (!text?.trim() || !this.primary) return;
    if (this.#clip?.text === text.replace(/\r/g, '').trimEnd()) return this.#pasteNodes(this.#clip.data, this.primary);
    const t = text.trim(), nodes = /^https?:\/\/\S+$/.test(t) ? [M.createNode(t.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), { link: M.safeLink(t) })] : M.textToNodes(text);
    this.#insertNodes(nodes, this.primary);
  }
  async #pasteNodes(data, parentId, index) {
    const nodes = data.nodes.map(M.cloneNode), map = new Map(), target = this.doc;
    try {
      if (data.docId !== target.id) {
        for (const [id, meta] of Object.entries(data.assets)) {
          const blob = await this.assets.blob({ id: data.docId, assets: data.assets }, id);
          if (blob) map.set(id, await this.assets.add(target, new File([blob], meta.name, { type: meta.mime })));
        }
        M.remapAssets(nodes, new Map([...map].map(([id, a]) => [id, a.id])));
      }
    } catch (e) { return oops(e); }
    if (this.doc?.id !== target.id) return;
    this.#insertNodes(nodes, parentId, index, () => {
      if (data.docId === target.id) Object.assign(this.doc.assets, { ...data.assets, ...this.doc.assets });
      for (const a of map.values()) this.doc.assets[a.id] = a.meta;
    });
  }
  #insertNodes(nodes, parentId, index = Infinity, extra = () => {}) {
    if (!nodes.length) return;
    this.change('Paste', (d) => {
      extra();
      const p = parentId && this.node(parentId);
      if (p) p.collapsed = false;
      nodes.forEach((n, k) => {
        if (parentId) { n.pos = null; if (p && this.index.get(parentId).depth > 0) n.side = null; } else if (n.pos) n.pos = { x: n.pos.x + 60, y: n.pos.y + 60 };
        M.insert(d, n, parentId, index + k);
      });
      this.sel = new Set(nodes.map((n) => n.id));
      this.primary = nodes[0].id;
    });
    this.r.reveal(this.primary);
  }
  #clipboard(e) {
    if (!this.doc || document.activeElement !== this.viewport || this.locked) return;
    if (e.type === 'paste') {
      e.preventDefault();
      const files = [...e.clipboardData.files], own = e.clipboardData.getData(CLIP), text = e.clipboardData.getData('text/plain');
      if (own) {
        try { return this.#pasteNodes(this.#trusted(JSON.parse(own)), this.primary); } catch { /* fall back to text */ }
      }
      if (files.length) this.addFiles(files);
      else this.pasteText(text);
    } else if (this.sel.size) {
      e.preventDefault();
      const p = this.#clip = this.#payload();
      e.clipboardData.setData('text/plain', p.text);
      e.clipboardData.setData(CLIP, JSON.stringify(p.data));
      if (e.type === 'cut') this.removeSelected();
    }
  }
  /** Clipboard data could come from another page, so it gets the same cleaning as a file. */
  #trusted(d) {
    const c = M.normalizeDoc({ roots: d.nodes, assets: d.assets });
    return { docId: String(d.docId), nodes: c.roots, assets: c.assets };
  }

  // ---------- pointer ----------
  #nodeAt(x, y) { return document.elementFromPoint(x, y)?.closest?.('.node')?.dataset.id || null; }
  #hover(id, kind = 'child') {
    if (this.hovered) this.r.els.get(this.hovered.id)?.classList.remove('drop-child', 'drop-before', 'drop-after');
    this.hovered = id ? { id, kind } : null;
    if (id) this.r.els.get(id)?.classList.add(`drop-${kind}`);
  }
  #down(e) {
    if (!this.doc) return;
    if (e.target.closest('[contenteditable]:not([contenteditable=false])')) return;
    this.#pointers.set(e.pointerId, e);
    if (this.#pointers.size === 2) return this.#pinch();
    if (e.button === 2) return;
    const role = e.target.closest('[data-role]')?.dataset.role, id = e.target.closest('.node')?.dataset.id, link = e.target.closest('[data-connector]')?.dataset.connector;
    e.preventDefault();
    this.commitEdit();
    this.viewport.focus({ preventScroll: true });
    this.viewport.setPointerCapture(e.pointerId);
    if (this.locked) return this.#startPan(e);
    if (e.button === 1) return this.#startPan(e);
    if (id && this.mode?.type === 'connect') { const { from } = this.mode; this.endMode(); return this.connect(from, id); }
    if (role === 'fold') { this.select([id], id, { reveal: false }); return this.fold([id]); }
    if (role === 'grip') return this.#resizeImage(e, id);
    if (role && id) { this.select([id], id, { reveal: false }); return this.emit('badge', role, id); }
    if (id) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) return this.toggleSelect(id);
      const multi = this.sel.has(id) && this.sel.size > 1;
      if (!multi) this.select([id], id, { reveal: false });
      return this.#startDrag(e, id, multi);
    }
    if (link) return this.emit('connector', link);
    if (e.shiftKey) return this.#marquee(e);
    this.#startPan(e);
  }
  #startPan(e) {
    let { clientX: x, clientY: y } = e, moved = 0;
    this.#gesture = {
      move: (ev) => { const dx = ev.clientX - x, dy = ev.clientY - y; moved += Math.abs(dx) + Math.abs(dy); ({ clientX: x, clientY: y } = ev); this.r.pan(dx, dy); this.viewport.classList.add('panning'); },
      up: () => { this.viewport.classList.remove('panning'); if (moved < 4 && !this.locked) { this.endMode(); this.emit('background'); } },
    };
  }
  #pinch() {
    this.#gesture?.cancel?.();
    const pts = () => [...this.#pointers.values()].map((p) => [p.clientX, p.clientY]);
    const info = () => { const [a, b] = pts(), r = this.viewport.getBoundingClientRect(); return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2 - r.left, y: (a[1] + b[1]) / 2 - r.top }; };
    let last = info();
    this.#gesture = {
      move: () => { if (this.#pointers.size < 2) return; const n = info(); this.r.pan(n.x - last.x, n.y - last.y); this.r.zoomTo((this.r.view.k * n.d) / last.d, n.x, n.y); last = n; },
      up: () => {},
    };
  }
  #marquee(e) {
    const b = this.viewport.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, box = h('div', { class: 'marquee' });
    this.viewport.append(box);
    let hit = [];
    this.#gesture = {
      move: (ev) => {
        const l = Math.min(x0, ev.clientX), t = Math.min(y0, ev.clientY), w = Math.abs(ev.clientX - x0), ht = Math.abs(ev.clientY - y0);
        Object.assign(box.style, { left: `${l - b.left}px`, top: `${t - b.top}px`, width: `${w}px`, height: `${ht}px` });
        const p = this.r.toWorld(l, t), q = this.r.toWorld(l + w, t + ht);
        hit = [...this.r.scene.nodes].filter(([, r]) => r.x < q.x && r.x + r.w > p.x && r.y < q.y && r.y + r.h > p.y).map(([id]) => id);
      },
      up: () => { box.remove(); if (hit.length) this.select(hit, hit[0], { reveal: false }); },
      cancel: () => box.remove(),
    };
  }
  #startDrag(e, id, multi) {
    const x0 = e.clientX, y0 = e.clientY;
    let ghost = null, target = null, ids, inside;
    const end = () => { ghost?.remove(); this.#hover(null); this.viewport.classList.remove('dragging'); ids?.forEach((i) => this.r.els.get(i)?.classList.remove('lifted')); };
    this.#gesture = {
      move: (ev) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
          ids = M.topmost(this.doc, this.sel);
          inside = new Set();
          const i = this.index;
          M.walk(ids.map((k) => i.get(k).node), (n) => { inside.add(n.id); });
          ghost = h('div', { class: 'ghost' }, ids.length > 1 ? `${ids.length} nodes` : this.node(id).text.slice(0, 60) || 'Node');
          document.body.append(ghost);
          this.viewport.classList.add('dragging');
          ids.forEach((k) => this.r.els.get(k)?.classList.add('lifted'));
        }
        ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 10}px)`;
        target = this.#dropTarget(this.r.toWorld(ev.clientX, ev.clientY), inside);
        this.#hover(target?.id, target?.kind);
      },
      up: (ev) => {
        end();
        if (!ghost) { if (multi) this.select([id], id, { reveal: false }); return; }
        this.#dropNodes(ids, target, ev, { x: (ev.clientX - x0) / this.r.view.k, y: (ev.clientY - y0) / this.r.view.k });
      },
      cancel: end,
    };
  }
  #dropTarget(p, inside) {
    let best = null;
    for (const [id, r] of this.r.scene.nodes) {
      if (inside.has(id)) continue;
      const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.w), dy = Math.max(r.y - p.y, 0, p.y - r.y - r.h), d = Math.hypot(dx, dy);
      if (d < 28 && (!best || d < best.d)) best = { id, r, d };
    }
    if (!best) return null;
    const { r } = best, isRoot = !this.index.get(best.id).parent || best.id === this.focus, along = ['down', 'bone'].includes(r.mode) ? (p.x - r.x) / r.w : (p.y - r.y) / r.h;
    return { id: best.id, kind: isRoot ? 'child' : along < 0.28 ? 'before' : along > 0.72 ? 'after' : 'child' };
  }
  #dropNodes(ids, target, e, delta) {
    const i = this.index, p = this.r.toWorld(e.clientX, e.clientY);
    if (target) {
      const t = i.get(target.id), sideOf = (root) => { const r = this.r.scene.nodes.get(root.id); return p.x < r.x + r.w / 2 ? 'left' : 'right'; };
      return this.change('Move', (d) => {
        if (target.kind === 'child') { t.node.collapsed = false; return M.move(d, ids, t.node.id, Infinity, t.depth === 0 ? sideOf(t.node) : null); }
        return M.move(d, ids, t.parent.id, t.index + (target.kind === 'after' ? 1 : 0), t.depth === 1 ? t.node.side : null);
      }, { anchor: t.node.id });
    }
    this.change('Move', (d) => {
      let did = false;
      for (const id of ids) {
        const x = i.get(id), r = this.r.scene.nodes.get(id);
        const at = { x: Math.round(r.x + r.w / 2 + delta.x), y: Math.round(r.y + r.h / 2 + delta.y) };
        if (!x.parent) { x.node.pos = at; did = true; }
        else if (e.altKey) { M.move(d, [id], null); x.node.pos = at; did = true; }
        else if (x.depth === 1 && d.layout === 'balanced') {
          const root = this.r.scene.nodes.get(x.root.id), side = p.x < root.x + root.w / 2 ? 'left' : 'right';
          if (side !== x.node.side) { x.node.side = side; did = true; }
        }
      }
      return did;
    }, { anchor: i.get(ids[0]).root.id === ids[0] && this.doc.roots.length > 1 ? this.doc.roots.find((r) => !ids.includes(r.id))?.id : i.get(ids[0]).root.id });
  }
  #move(e) {
    if (!this.#pointers.has(e.pointerId)) return;
    this.#pointers.set(e.pointerId, e);
    this.#gesture?.move(e);
  }
  #up(e) {
    if (!this.#pointers.delete(e.pointerId)) return;
    const g = this.#gesture;
    this.#gesture = null;
    if (e.type === 'pointercancel') g?.cancel?.();
    else g?.up?.(e);
  }
  /** Esc during a drag puts everything back. */
  cancelGesture() {
    if (!this.#gesture) return false;
    this.#gesture.cancel?.();
    this.#gesture = null;
    return true;
  }
  #dbl(e) {
    if (!this.doc || this.locked || e.target.closest('[data-role], [contenteditable]:not([contenteditable=false])')) return;
    // Pointer capture retargets the event to the viewport, so look the node up by position.
    const id = this.#nodeAt(e.clientX, e.clientY);
    if (id) return e.target.closest('.pic') || document.elementFromPoint(e.clientX, e.clientY)?.closest('.pic') ? this.emit('badge', 'image', id) : this.startEdit(id);
    if (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-connector]')) return;
    const p = this.r.toWorld(e.clientX, e.clientY);
    this.add('root', { pos: { x: Math.round(p.x), y: Math.round(p.y) } });
  }
  #wheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : 1, b = this.viewport.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) this.r.zoomTo(this.r.view.k * Math.exp(-clamp(e.deltaY * unit, -80, 80) * 0.006), e.clientX - b.left, e.clientY - b.top);
    else this.r.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, e.shiftKey && !e.deltaX ? 0 : -e.deltaY * unit);
  }
  #context(e) {
    if (!this.doc || this.locked || this.editing) return;
    e.preventDefault();
    this.#pointers.clear();
    const id = this.#nodeAt(e.clientX, e.clientY);
    if (id && !this.sel.has(id)) this.select([id], id, { reveal: false });
    this.emit('context', { x: e.clientX, y: e.clientY }, id);
  }
  #drop(e) {
    e.preventDefault();
    const id = this.#nodeAt(e.clientX, e.clientY) || this.primary, files = [...e.dataTransfer.files], text = e.dataTransfer.getData('text/plain');
    this.#hover(null);
    if (!this.doc || this.locked) return;
    if (id) this.select([id], id, { reveal: false });
    if (files.length) this.addFiles(files, id);
    else this.pasteText(text);
  }
}
