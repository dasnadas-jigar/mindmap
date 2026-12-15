// The editor page: top bar, floating toolbar, panels, menus and dialogs around the canvas.
import { h, $, isMac, isTyping, pickFiles, download, debounce } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { button, iconButton, toast, oops, dialog, menu, toggle, select, field } from '../ui/ui.js';
import { COMMANDS, PRESETS, byId } from './commands.js';
import { Shortcuts, pretty, comboOf, RESERVED } from './shortcuts.js';
import { commandPalette, pickNode } from './palette.js';
import { Editor } from './editor.js';
import { Outline } from './outline.js';
import { present } from './present.js';
import { stylePanel } from '../panels/style.js';
import { detailsPanel } from '../panels/details.js';
import { measuresPanel, storyboardPanel, historyPanel } from '../panels/side.js';
import { LAYOUTS, createMap, walk, cloneNode, assetsUsed, progressOf, remapAssets, uid } from '../core/model.js';
import { statusOf, STATUS } from '../core/rules.js';
import { exportMap } from '../io/export.js';
import { isImage, IMAGE_TYPES } from '../storage/assets.js';

const PANELS = { style: stylePanel, details: detailsPanel, measures: measuresPanel, storyboard: storyboardPanel, history: historyPanel };

export class EditorView {
  pointing = false; // the floating toolbar is for pointer users; by keyboard it would only cover neighbours
  constructor(host, app) {
    this.app = app;
    this.keys = new Shortcuts();
    this.canvas = h('div', { class: 'canvas', tabindex: '0', role: 'tree', 'aria-label': 'Mind map', 'aria-multiselectable': 'true' });
    const ed = this.ed = new Editor(this.canvas, app.assets);
    this.ctx = { ed, view: this, app };
    this.#build(host);
    this.outline = new Outline($('.outline', host), ed);

    this.canvas.addEventListener('keydown', (e) => { this.pointing = false; this.#key(e); this.#place(); });
    this.canvas.addEventListener('pointerdown', () => { this.pointing = true; }, true);
    // Save works from anywhere, even while typing, and never opens the browser's "Save page" dialog.
    addEventListener('keydown', (e) => {
      const combo = comboOf(e);
      if (!combo || this.keys.map.get(combo)?.id !== 'save') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (app.page.hidden || !ed.doc) { app.flush().catch(oops); return; }
      const field = document.activeElement;
      if (ed.editing) ed.commitEdit(); // node text being typed
      else if (field?.matches('input, textarea, select')) field.dispatchEvent(new Event('change', { bubbles: true })); // a panel field, which saves on change
      this.saveNow().catch(oops);
    }, true);
    // Esc on the floating toolbar puts it away and returns to the map, keeping the selection.
    this.bar.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.pointing = false; this.#place(); this.canvas.focus(); } });
    ed.on('change', () => { app.saveSoon(ed.doc); this.refresh(); this.#applyFilter(); })
      .on('select', () => this.refresh())
      .on('view', () => this.#place())
      .on('open', () => { this.pointing = false; this.#place(); this.title.value = ed.doc.title; this.closeFind(false); this.refresh(true); })
      .on('focus', () => this.#hint())
      .on('mode', () => this.#hint())
      .on('badge', (role, id) => this.#badge(role, id))
      .on('connector', (id) => { const c = ed.doc.connectors.find((x) => x.id === id); if (c) { ed.select([c.from]); this.panel('details', id, true); } })
      .on('context', (at, id) => this.contextMenu(at, id));
  }
  say(m, o) { return toast(m, { ms: 3500, ...o }); }
  run(id) { byId[id].run(this.ctx); }
  tip(id) { const k = this.keys.first(id); return byId[id].title + (k ? ` (${pretty(k, isMac)})` : ''); }
  #cmd(id, label) { return h('button', { type: 'button', class: 'icon-btn', title: this.tip(id), 'aria-label': byId[id].title, dataset: { cmd: id }, onclick: () => this.run(id) }, icon(byId[id].icon), label && h('span', null, label)); }

  #build(host) {
    const { app, ed } = this;
    this.title = h('input', { class: 'title', type: 'text', maxlength: 300, 'aria-label': 'Map title', spellcheck: 'false' });
    this.title.addEventListener('change', () => { const t = this.title.value.trim() || 'Untitled map'; this.title.value = t; ed.change('Rename map', (d) => { d.title = t; }); });
    this.title.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') this.title.value = ed.doc.title; this.canvas.focus(); } });
    this.bar = h('div', { class: 'node-bar', role: 'toolbar', 'aria-label': 'Node actions' },
      ['child', 'sibling', 'edit', 'color', 'image', 'note', 'link', 'stickers', 'delete'].map((id) => this.#cmd(id)), iconButton('more', 'More actions', (e) => this.contextMenu(e.currentTarget, ed.primary)));
    this.side = h('aside', { class: 'panel', hidden: true, 'aria-label': 'Side panel' });
    this.hint = h('div', { class: 'mode-hint', hidden: true, role: 'status' });
    this.zoomLabel = h('button', { type: 'button', class: 'zoom-label', title: 'Reset zoom to 100%', onclick: () => ed.r.zoomTo(1, undefined, undefined, true) }, '100%');
    this.findBar = h('div', { class: 'find', hidden: true, role: 'search' });
    host.append(
      h('header', { class: 'topbar' },
        h('div', { class: 'bar-left' }, iconButton('back', 'All maps', () => app.go('')), this.title, app.statusButton()),
        h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'View and style' }, this.#cmd('undo'), this.#cmd('redo'), h('span', { class: 'sep' }), this.#cmd('outline', 'Outline'),
          h('button', { type: 'button', class: 'icon-btn', title: 'Layout', 'aria-label': 'Layout', onclick: (e) => menu(e.currentTarget, Object.entries(LAYOUTS).map(([id, label]) => ({ label, checked: ed.doc.layout === id, run: () => { ed.change('Layout', (d) => { d.layout = id; }); ed.r.fit(); } }))) }, icon('layout'), h('span', null, 'Layout')),
          this.#cmd('styles', 'Style'), h('button', { type: 'button', class: 'icon-btn', title: 'Node details', 'aria-label': 'Node details', dataset: { panel: 'details' }, onclick: () => this.panel('details') }, icon('note'), h('span', null, 'Details')),
          h('span', { class: 'sep' }), this.#cmd('find'), h('button', { type: 'button', class: 'icon-btn', title: 'More', 'aria-label': 'More', onclick: (e) => this.moreMenu(e.currentTarget) }, icon('more'))),
        h('div', { class: 'bar-right' }, button('Present', () => this.run('present'), { icon: 'present', title: this.tip('present'), 'aria-label': 'Present' }),
          button('Export', (e) => this.exportMenu(e.currentTarget), { icon: 'export', kind: 'primary', 'aria-label': 'Export' }), app.accountButton())),
      h('div', { class: 'work' },
        h('aside', { class: 'outline', hidden: true, 'aria-label': 'Outline' }, h('header', null, h('h2', null, 'Outline'), iconButton('close', 'Close outline', () => { this.outline.toggle(false); this.#bars(); this.canvas.focus(); })), h('div', { class: 'o-list' })),
        h('main', { class: 'stage' }, this.canvas, this.bar, this.hint, this.findBar, h('div', { class: 'tips' }),
          h('div', { class: 'zoom', role: 'toolbar', 'aria-label': 'Zoom' }, this.#cmd('zoomout'), this.zoomLabel, this.#cmd('zoomin'), this.#cmd('fit'), this.#cmd('help'))),
        this.side));
  }

  // ---------- keys ----------
  #key(e) {
    const { ed } = this;
    if (!ed.doc || ed.locked || isTyping(e.target)) return;
    if (ed.mode?.type === 'connect' && e.key === 'Enter') { e.preventDefault(); return this.connectFromList(ed.mode.from); }
    const hit = this.keys.find(e, ['down', 'org'].includes(ed.doc.layout));
    if (!hit || hit.cmd.native) return;
    e.preventDefault();
    hit.cmd.run(this.ctx, hit.combo);
  }
  /** Esc backs out one layer of state at a time. It never moves the selection. */
  escape() {
    const { ed } = this;
    if (ed.cancelGesture() || ed.endMode()) return;
    if (document.body.classList.contains('zen')) return this.zen();
    if (!this.findBar.hidden) return this.closeFind();
    if (ed.focus) return ed.setFocus(null);
    if (!this.side.hidden) return this.closePanel();
    if (ed.sel.size > 1) return ed.select([ed.primary]);
  }

  // ---------- panels ----------
  /** Open a panel, or close it when it is already showing the same thing. */
  panel(name, section, keep = false) {
    const same = !this.side.hidden && this.current === name && !keep && (!section || this.section === section);
    if (same) return this.closePanel();
    this.current = name;
    this.section = section;
    this.side.hidden = false;
    this.refresh(true, section);
    this.ed.r.reveal(this.ed.primary);
    if (!section && !keep) this.side.querySelector('.panel-body button, .panel-body input')?.focus({ preventScroll: true });
  }
  closePanel() { this.side.hidden = true; this.current = null; this.#bars(); this.canvas.focus(); }
  /** Redraw the open panel. While a field in it is in use the redraw waits, so typing is never interrupted. */
  refresh(force = false, focus = null) {
    this.#bars();
    if (this.side.hidden || !this.ed.doc) return;
    const active = document.activeElement, inside = this.side.contains(active);
    if (!force && inside && active.matches('textarea, input:not([type=checkbox]), select:focus')) {
      if (active.matches('select')) { /* selects finish at once */ } else {
        if (!this.waiting) { this.waiting = true; active.addEventListener('blur', () => { this.waiting = false; setTimeout(() => this.refresh()); }, { once: true }); }
        return;
      }
    }
    const all = () => [...this.side.querySelectorAll('button, input, select, textarea, summary')], at = inside ? all().indexOf(active) : -1;
    const p = PANELS[this.current](this.ctx, this.current === 'style' && !force ? undefined : focus || this.section), scroll = this.side.querySelector('.panel-body')?.scrollTop || 0;
    if (p.still && !force) return;
    this.side.replaceChildren(h('header', null, h('h2', null, p.title), iconButton('close', 'Close panel', () => this.closePanel())), h('div', { class: 'panel-body' }, p.body));
    this.side.querySelector('.panel-body').scrollTop = scroll;
    const target = focus && this.side.querySelector(`[data-focus="${CSS.escape(focus)}"]`);
    if (target) { target.focus(); target.closest('section')?.scrollIntoView({ block: 'nearest' }); } else if (at >= 0) all()[Math.min(at, all().length - 1)]?.focus({ preventScroll: true });
  }
  #bars() {
    const { ed } = this;
    if (!ed.doc) return;
    const set = (id, dis) => document.querySelectorAll(`.topbar [data-cmd="${id}"]`).forEach((b) => { b.disabled = dis; });
    set('undo', !ed.history.past.length);
    set('redo', !ed.history.future.length);
    const on = (q, v) => $(`.topbar ${q}`)?.setAttribute('aria-pressed', String(v)), open = !this.side.hidden && this.current;
    on('[data-cmd=outline]', this.outline?.open);
    on('[data-cmd=styles]', open === 'style');
    on('[data-panel=details]', open === 'details');
    if (document.activeElement !== this.title) this.title.value = ed.doc.title;
  }
  /** Keep the floating toolbar beside the selected node and inside the window. */
  #place() {
    const { ed, bar, canvas } = this, r = ed.doc && this.pointing && ed.primary && ed.sel.size && !ed.editing && !ed.locked && ed.r.screenRect(ed.primary);
    this.zoomLabel.textContent = `${Math.round(ed.r.view.k * 100)}%`;
    bar.hidden = !r || r.x + r.w < 0 || r.y + r.h < 0 || r.x > canvas.clientWidth || r.y > canvas.clientHeight;
    if (bar.hidden) return;
    const w = bar.offsetWidth, ht = bar.offsetHeight, above = r.y - ht - 14;
    bar.style.left = `${Math.max(8, Math.min(canvas.clientWidth - w - 8, r.x + r.w / 2 - w / 2))}px`;
    bar.style.top = `${above > 8 ? above : Math.min(canvas.clientHeight - ht - 8, r.y + r.h + 14)}px`;
  }
  #hint() {
    const { ed, hint } = this;
    const kids = ed.mode ? ['Click the node to connect to, or press Enter to pick from a list.', button('Cancel', () => { ed.endMode(); this.canvas.focus(); })]
      : ed.focus ? [`Showing one branch: ${ed.node(ed.focus)?.text.slice(0, 40) || 'node'}`, button('Show whole map', () => { ed.setFocus(null); this.canvas.focus(); })] : [];
    hint.hidden = !kids.length;
    hint.replaceChildren(...kids);
  }

  // ---------- menus ----------
  #item(id, extra) { const c = byId[id]; return { label: c.title, icon: c.icon, keys: pretty(this.keys.first(id), isMac), run: () => c.run(this.ctx), ...extra }; }
  contextMenu(at, id) {
    const i = (x, e) => this.#item(x, e);
    menu(at, id ? [i('child'), i('sibling'), i('parent'), '-', i('copy'), i('cut'), i('paste'), i('duplicate'), '-', i('image'), i('attachment'), i('note'), i('link'), i('stickers'), i('tags'), i('progress'), '-',
      i('connector'), i('group'), i('summary'), i('bookmark'), '-', i('fold'), i('focus'), i('moveto'), i('flip'), i('detach'), i('split'), '-', i('copystyle'), i('pastestyle'), i('clearstyle'), '-', i('delete', { danger: true })]
      : [i('root'), i('paste'), i('all'), '-', i('fit'), i('expandall'), i('collapseall'), '-', i('styles'), i('savetemplate'), i('palette')], { label: 'Actions' });
  }
  exportMenu(at) {
    const go = (k) => () => exportMap(this.ed, this.app.assets, k).catch(oops);
    menu(at, [{ heading: 'Picture' }, { label: 'PNG image', icon: 'image', run: go('png') }, { label: 'JPG image', icon: 'image', run: go('jpg') }, { label: 'SVG drawing', icon: 'image', run: go('svg') }, { label: 'PDF (print)', icon: 'export', run: go('pdf') },
      { heading: 'Document' }, { label: 'JSON backup with images', icon: 'export', run: () => this.app.exportJson(this.ed.doc) }, { label: 'Markdown outline', icon: 'outline', run: go('md') }, { label: 'OPML outline', icon: 'outline', run: go('opml') }], { label: 'Export' });
  }
  moreMenu(at) {
    const i = (x) => this.#item(x);
    menu(at, [i('palette'), i('storyboard'), i('measures'), i('history'), i('focus'), i('zen'), '-', i('expandall'), i('collapseall'), '-', { label: 'Duplicate map', icon: 'copy', run: () => this.app.flush().then(() => this.app.duplicate(this.ed.doc.id)).then((id) => id && this.app.go(`map/${id}`), oops) }, i('savetemplate'), '-', i('help')]);
  }

  // ---------- commands that need the app ----------
  palette() { commandPalette(this.ctx, this.keys); }
  toggleOutline() { this.outline.toggle(); this.#bars(); if (!this.outline.open) this.canvas.focus(); }
  zen() { document.body.classList.toggle('zen'); if (document.body.classList.contains('zen')) { this.closePanel(); this.say('Zen mode. Press Esc to leave.'); } this.canvas.focus(); }
  present() { this.closePanel(); this.outline.toggle(false); this.closeFind(); this.endShow = present(this.ed, () => { this.endShow = null; }); }
  async saveNow() { await this.app.flush(); const s = this.app.sync; if (!s) return this.say('Saved on this device.'); this.say((await s.flush()) ? 'Saved to Google Drive.' : 'Saved on this device. Google Drive will follow when it is connected.'); }
  async saveTemplate() {
    const name = h('input', { type: 'text', value: `${this.ed.doc.title} style`, maxlength: 120, autofocus: true, 'aria-label': 'Template name' });
    let nodes = false;
    const r = await dialog({
      title: 'Save as template', body: h('div', { class: 'stack' }, field('Name', name), toggle('Include the nodes as a starting structure', false, (v) => { nodes = v; }), h('p', { class: 'muted' }, 'Colors, fonts, shapes, layout and rules are always saved.')),
      actions: [{ label: 'Cancel', value: null }, { label: 'Save template', kind: 'primary', get: () => ({ title: name.value.trim() || 'My template' }) }],
    });
    if (!r) return;
    try { await this.app.saveTemplate(this.ed.doc, r.title, nodes); this.say(`Template "${r.title}" saved. Find it in Style, under My templates.`); this.refresh(true); } catch (e) { oops(e); }
  }
  async addImage() { const f = await pickFiles(IMAGE_TYPES.join(','), true); if (f.length) { await this.ed.addFiles(f.filter(isImage)); } this.canvas.focus(); }
  async attachFile() { const f = await pickFiles('', true), id = this.ed.primary; for (const x of f) await this.#attach(x, id); this.canvas.focus(); }
  async #attach(file, id) {
    const { ed } = this, doc = ed.doc;
    try {
      const a = await this.app.assets.add(doc, file);
      if (ed.doc?.id === doc.id) ed.change('Attach file', (d) => { const n = ed.node(id); if (!n) return false; d.assets[a.id] = a.meta; n.attachments.push({ asset: a.id }); });
    } catch (e) { oops(e); }
  }
  attachment() { if (this.ed.node()?.attachments.length) this.panel('details', 'files', true); else this.attachFile(); }
  async replaceImage() {
    const { ed } = this, n = ed.node(), doc = ed.doc, [f] = await pickFiles(IMAGE_TYPES.join(','));
    if (!f || !n) return;
    try {
      const a = await this.app.assets.add(doc, f);
      ed.change('Replace image', (d) => { const x = ed.node(n.id); if (!x?.image) return false; d.assets[a.id] = a.meta; x.image = { ...x.image, asset: a.id, h: Math.max(16, Math.round((x.image.w * a.h) / a.w)) }; });
    } catch (e) { oops(e); }
  }
  async backgroundImage() {
    const { ed } = this, doc = ed.doc, [f] = await pickFiles(IMAGE_TYPES.join(','));
    if (!f) return;
    try { const a = await this.app.assets.add(doc, f); ed.change('Background image', (d) => { d.assets[a.id] = a.meta; d.backgroundImage = { asset: a.id, opacity: 0.3 }; }); } catch (e) { oops(e); }
  }
  async viewAsset(id) {
    const m = this.ed.doc.assets[id], url = await this.app.assets.url(this.ed.doc, id).catch(() => null);
    if (!url) return this.say('This image is in Google Drive. Connect to download it.');
    dialog({ title: m.name, wide: true, className: 'lightbox', body: h('img', { src: url, alt: m.name }), actions: [{ label: 'Download', get: () => { this.downloadAsset(id); } }, { label: 'Close', value: null, kind: 'primary' }] });
  }
  async downloadAsset(id) {
    try { const b = await this.app.assets.blob(this.ed.doc, id); if (b) download(b, this.ed.doc.assets[id].name); else this.say('This file is in Google Drive. Connect to download it.'); } catch (e) { oops(e); }
  }
  openLink(link) {
    if (!link) return this.say('This node has no link.');
    if (link.startsWith('map:')) return this.app.openLinked(link.slice(4));
    window.open(link, '_blank', 'noopener,noreferrer');
  }
  #badge(role, id) {
    const n = this.ed.node(id);
    if (role === 'link') this.openLink(n.link);
    else if (role === 'image') this.viewAsset(n.image.asset);
    else if (role === 'bookmark') this.find('bookmarks');
    else if (role === 'progress') { // the ring works as a checkbox; a parent's ring only reports
      if (n.children.some((c) => progressOf(c) != null)) this.panel('details', role, true);
      else this.ed.change('Progress', () => { const x = this.ed.node(id); x.progress = x.progress >= 100 ? 0 : 100; });
    }
    else this.panel('details', role === 'attachment' ? 'files' : role, true);
  }
  async connectFromList(from = this.ed.primary) {
    this.ed.endMode();
    const to = await pickNode(this.ed.doc, 'Connect to', new Set());
    if (to) this.ed.connect(from, to);
  }
  async moveTo() {
    const { ed } = this, ids = [...ed.sel];
    if (!ids.length) return;
    const to = await pickNode(ed.doc, 'Move to', new Set(ids));
    if (to) ed.moveTo(ids, to);
  }
  /** Turn the selected branch into its own map and leave a linked node behind. */
  async splitMap() {
    const { ed, app } = this, e = ed.index.get(ed.primary), src = ed.doc;
    if (!e?.parent) return this.say('Select a branch other than the main node.');
    if (!e.node.children.length) return this.say('This node has nothing below it to split off.');
    try {
      const root = cloneNode(e.node), doc = createMap({ title: e.node.text.split('\n')[0] || 'Linked map', roots: [Object.assign(root, { side: null, pos: null, link: '' })], layout: src.layout, theme: src.theme, rules: structuredClone(src.rules), measures: structuredClone(src.measures) });
      const map = new Map([...assetsUsed([root])].map((id) => [id, uid()]));
      for (const [a, b] of map) { const m = src.assets[a]; doc.assets[b] = { name: m.name, mime: m.mime, size: m.size }; }
      remapAssets(doc.roots, map);
      await app.copyAssets(src, doc.id, map);
      await app.saveNew(doc);
      ed.change('Split branch', () => { const n = ed.node(e.node.id); n.children = []; n.collapsed = false; n.link = `map:${doc.id}`; });
      this.say('The branch is now its own map.', { action: { label: 'Open it', run: () => app.go(`map/${doc.id}`) }, ms: 7000 });
    } catch (x) { oops(x); }
  }

  // ---------- find and filter ----------
  find(kind = null) {
    const { ed } = this, f = (this.filter ||= { q: '', tag: '', status: '', bookmarks: false });
    if (kind === 'bookmarks') f.bookmarks = true;
    const tags = new Set();
    walk(ed.doc.roots, (n) => { n.tags.forEach((t) => tags.add(t)); });
    const input = h('input', { type: 'search', value: f.q, placeholder: 'Find in nodes and notes', 'aria-label': 'Find', spellcheck: 'false' }), count = h('span', { class: 'count', 'aria-live': 'polite' });
    this.findCount = count;
    const live = debounce(() => { f.q = input.value; this.at = -1; this.#applyFilter(); }, 120);
    input.addEventListener('input', live);
    const step = (d) => { if (live.pending()) { live.cancel(); f.q = input.value; this.#applyFilter(); } if (!this.hits?.length) return; this.at = ((this.at ?? -1) + d + this.hits.length) % this.hits.length; ed.goTo(this.hits[this.at]); this.#applyFilter(); };
    this.findBar.replaceChildren(icon('search'), input, count, iconButton('up', 'Previous match', () => step(-1)), iconButton('down', 'Next match', () => step(1)),
      tags.size > 0 && select({ '': 'Any tag', ...Object.fromEntries([...tags].map((t) => [t, t])) }, f.tag, (v) => { f.tag = v; this.#applyFilter(); }, { 'aria-label': 'Tag' }) || '',
      select({ '': 'Any status', ...STATUS }, f.status, (v) => { f.status = v; this.#applyFilter(); }, { 'aria-label': 'Status' }), toggle('Bookmarks', f.bookmarks, (v) => { f.bookmarks = v; this.#applyFilter(); }), iconButton('close', 'Close find', () => this.closeFind()));
    this.findBar.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') this.closeFind(); else if (e.key === 'Enter' && e.target === input) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } };
    this.findBar.hidden = false;
    this.at = -1;
    this.#applyFilter();
    input.focus();
    input.select();
  }
  #applyFilter() {
    if (this.findBar.hidden || this.filtering) return;
    const { ed, filter: f } = this, q = f.q.trim().toLowerCase(), on = q || f.tag || f.status || f.bookmarks;
    this.hits = [];
    if (on) walk(ed.doc.roots, (n) => {
      if ((!q || `${n.text}\n${n.note}\n${n.tags.join('\n')}`.toLowerCase().includes(q)) && (!f.tag || n.tags.includes(f.tag)) && (!f.status || statusOf(progressOf(n)) === f.status) && (!f.bookmarks || n.bookmark)) this.hits.push(n.id);
    });
    this.findCount.textContent = !on ? '' : this.hits.length ? `${this.at >= 0 ? `${this.at + 1} of ` : ''}${this.hits.length}` : 'No matches';
    this.filtering = true;
    ed.setFilter(on ? new Set(this.hits) : null);
    this.filtering = false;
  }
  closeFind(refocus = true) {
    if (this.findBar.hidden) return;
    this.findBar.hidden = true;
    this.filter = null;
    if (this.ed.doc) this.ed.setFilter(null);
    if (refocus) this.canvas.focus();
  }

  // ---------- help ----------
  help() {
    const { keys } = this, host = h('div');
    const draw = () => {
      const groups = Map.groupBy ? Map.groupBy(COMMANDS.filter((c) => c.id !== 'escape'), (c) => c.group) : COMMANDS.reduce((m, c) => m.set(c.group, [...(m.get(c.group) || []), c]), new Map());
      host.replaceChildren(
        h('div', { class: 'row wrap' }, field('Shortcut set', select(Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v.name])), keys.settings.preset, (v) => { keys.update({ preset: v }); draw(); })), toggle('Single-letter shortcuts', keys.settings.letters, (v) => { keys.update({ letters: v }); draw(); }),
          Object.keys(keys.settings.custom).length > 0 && button('Reset my changes', () => { keys.update({ custom: {} }); draw(); })),
        h('p', { class: 'muted' }, 'Click a shortcut to change it. In top-down layouts Tab and Enter swap. While editing: Enter saves, Shift+Enter adds a line, Esc cancels, Tab saves and adds a child.'),
        h('div', { class: 'keys' }, [...groups].map(([g, list]) => h('section', null, h('h3', null, g), list.map((c) => h('div', { class: 'key-row' }, h('span', { class: 'grow' }, c.title),
          h('button', { type: 'button', class: 'key-btn', disabled: c.native, 'aria-label': `Change shortcut for ${c.title}`, onclick: (e) => capture(e.currentTarget, c) }, keys.keys[c.id].length ? (c.id === 'level' ? h('kbd', null, '1–9') : keys.keys[c.id].map((k) => h('kbd', null, pretty(k, isMac)))) : h('small', null, 'Set'))))))));
    };
    const capture = (b, c) => {
      b.replaceChildren(h('small', null, 'Press keys…'));
      const stop = () => { b.removeEventListener('keydown', on, true); b.removeEventListener('blur', cancel); };
      const cancel = () => { stop(); draw(); };
      const on = (e) => {
        const k = comboOf(e);
        e.preventDefault();
        e.stopPropagation();
        if (!k) return;
        stop();
        if (k !== 'Escape') {
          if (RESERVED.includes(k)) this.say(`${pretty(k, isMac)} belongs to the browser. Choose another.`);
          else { const lost = keys.bind(c.id, k); if (lost) this.say(`${pretty(k, isMac)} was moved from "${lost.title}".`); }
        }
        draw();
      };
      b.addEventListener('keydown', on, true);
      b.addEventListener('blur', cancel);
      b.focus();
    };
    draw();
    dialog({ title: 'Keyboard shortcuts', wide: true, body: host });
  }
  /** One line of essentials on the very first map. */
  tips() {
    const host = $('.tips'), k = (id, label) => h('span', null, h('kbd', null, pretty(this.keys.first(id), isMac)), label);
    if (localStorage.getItem('mindmap.tips')) return;
    host.replaceChildren(k('child', 'Add child'), k('sibling', 'Add sibling'), k('edit', 'Edit'), k('palette', 'All commands'),
      iconButton('close', 'Dismiss tips', () => { host.replaceChildren(); localStorage.setItem('mindmap.tips', '1'); this.canvas.focus(); }));
  }
}
