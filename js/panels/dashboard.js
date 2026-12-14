// Home: all maps and templates for the current owner.
import { h, ago, pickFiles } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { button, iconButton, menu, select, thumb, dialog, oops } from '../ui/ui.js';
import { themeThumb } from './style.js';
import { STARTERS } from '../core/starters.js';
import { countNodes, nodesToText } from '../core/model.js';
import { APP_NAME } from '../config.js';

const SORTS = { recent: 'Last edited', name: 'Name', size: 'Most topics' };
const MODES = { system: 'Match system', light: 'Light', dark: 'Dark' };
const ACCEPT = '.json,.mup,.mm,.opml,.xml,.md,.markdown,.txt';

export class Dashboard {
  tab = 'map'; q = ''; sort = 'recent';
  constructor(host, app) {
    Object.assign(this, { host, app, cache: new Map() });
    this.search = h('input', { type: 'search', placeholder: 'Search titles and topics', 'aria-label': 'Search', oninput: () => { this.q = this.search.value.trim().toLowerCase(); this.draw(); } });
    this.notice = h('div');
    this.heading = h('h1');
    this.listHeading = h('h2');
    this.starters = h('section', { 'aria-label': 'Start a new map' }, h('div', { class: 'section-head' }, h('h2', null, 'Start a new map')), h('div', { class: 'starters' }, STARTERS.map((s) =>
      h('button', { type: 'button', class: 'starter', onclick: () => this.#start(s.build()) }, s.id === 'blank' ? h('div', { class: 'thumb blank' }, icon('plus')) : thumb(s.build()), h('span', null, s.name)))));
    this.grid = h('div', { class: 'cards' });
    this.tabs = h('div', { class: 'side-nav', role: 'tablist', 'aria-label': 'Library' });
    this.storage = h('div');
    this.who = h('span', { class: 'who' });
    const account = app.accountButton();
    host.append(
      h('aside', { class: 'sidebar' }, h('div', { class: 'brand' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), APP_NAME),
        button('New map', () => this.create(), { icon: 'plus', kind: 'primary keep' }), this.tabs,
        h('div', { class: 'side-foot' }, this.storage, h('div', { class: 'side-account' }, account, this.who, h('button', { type: 'button', class: 'icon-btn', title: 'Appearance', 'aria-label': 'Appearance', onclick: (e) => menu(e.currentTarget, [{ heading: 'Appearance' }, ...Object.entries(MODES).map(([id, label]) => ({ label, checked: (app.mode() || 'system') === id, run: () => app.setMode(id === 'system' ? null : id) }))]) }, icon('contrast'))))),
      h('main', { class: 'home-body' }, this.notice,
        h('div', { class: 'home-head' }, this.heading, h('div', { class: 'search' }, icon('search', 16), this.search), button('Import', () => this.import(), { icon: 'import' })),
        this.starters,
        h('section', null, h('div', { class: 'section-head' }, this.listHeading, select(SORTS, this.sort, (v) => { this.sort = v; this.draw(); }, { 'aria-label': 'Sort by' })), this.grid)));
    host.addEventListener('dragover', (e) => e.preventDefault());
    host.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) this.importAll([...e.dataTransfer.files]); });
  }
  async draw() {
    const { app } = this, turn = (this.turn = (this.turn || 0) + 1), all = await app.repo.list(app.owner);
    if (turn !== this.turn) return;
    const count = (k) => all.filter((r) => r.kind === k).length;
    this.tabs.replaceChildren(...[['map', 'Maps', 'child'], ['template', 'Templates', 'template']].map(([k, name, ic]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(this.tab === k), onclick: () => { this.tab = k; this.draw(); } }, icon(ic), name, h('small', null, String(count(k))))));
    this.heading.textContent = this.tab === 'map' ? 'Maps' : 'Templates';
    this.listHeading.textContent = this.q ? 'Search results' : this.tab === 'map' ? 'Your maps' : 'Your templates';
    this.starters.hidden = this.tab !== 'map' || !!this.q;
    this.#notice(all);
    const by = { recent: (a, b) => (b.updatedAt > a.updatedAt ? 1 : -1), name: (a, b) => a.title.localeCompare(b.title), size: (a, b) => countNodes(b.doc) - countNodes(a.doc) }[this.sort];
    const list = all.filter((r) => r.kind === this.tab && (!this.q || r.title.toLowerCase().includes(this.q) || nodesToText(r.doc.roots || []).toLowerCase().includes(this.q))).sort(by);
    this.grid.replaceChildren(...(list.length ? list.map((r) => this.#card(r)) : [this.#empty(count(this.tab))]));
  }
  #notice() {
    const { app } = this, { account } = app;
    this.notice.replaceChildren(...(app.persistent ? [] : [h('div', { class: 'notice' }, icon('cloud-off'), h('p', null, 'This browser is blocking storage, so maps will be lost when you close the tab. Export them, or connect Google Drive.'))]));
    this.who.textContent = account?.name || '';
    this.who.title = account?.email || '';
    if (account) { if (!this.status) this.status = app.statusButton(); this.storage.replaceChildren(this.status); return; }
    this.storage.replaceChildren(h('div', { class: 'storage' }, h('h2', null, icon('device', 16), 'Saved in this browser'), h('p', { class: 'muted' }, 'Connect Google Drive to open your maps on any device.'), button('Connect Google Drive', () => app.signIn(), { class: 'btn keep' })));
  }
  async #start(d) { try { await this.app.saveNew(d); this.app.go(`map/${d.id}`); } catch (e) { oops(e); } }
  #empty(total) {
    if (total) return h('div', { class: 'empty-state' }, h('h2', null, 'Nothing matches'), h('p', null, 'Try a different word. Search looks at titles and topics.'));
    return this.tab === 'map' ? h('div', { class: 'empty-state' }, h('h2', null, 'Start your first map'), h('p', null, 'Begin with one idea, or pick a ready-made structure.'), button('New map', () => this.create(), { icon: 'plus', kind: 'primary' }))
      : h('div', { class: 'empty-state' }, h('h2', null, 'No templates yet'), h('p', null, 'Open a map, style it the way you like, then choose "Save current look" in the Style panel.'), button('Load template file', () => this.import(), { icon: 'import' }));
  }
  #thumb(r) {
    const c = this.cache.get(r.id);
    if (c?.seq === r.seq && c.owner === r.owner) return c.el.cloneNode(true);
    const el = r.doc.roots ? thumb(r.doc) : themeThumb(r.doc.theme, r.doc.layout);
    this.cache.set(r.id, { seq: r.seq, owner: r.owner, el });
    return el.cloneNode(true);
  }
  #card(r) {
    const { app } = this, isMap = r.kind === 'map', open = () => (isMap ? app.go(`map/${r.id}`) : app.createFrom(r.doc).catch(oops)), n = r.doc.roots ? countNodes(r.doc) : 0;
    const state = app.sync ? (r.dirty ? ['device', 'Waiting to upload'] : ['cloud', 'In Google Drive']) : ['device', 'On this device'];
    return h('article', { class: 'card' },
      h('button', { type: 'button', class: 'card-open', 'aria-label': `${isMap ? 'Open' : 'New map from'} ${r.title}`, onclick: open }, this.#thumb(r)),
      h('div', { class: 'card-foot' }, h('div', { class: 'grow' }, h('h2', { title: r.title }, r.title), h('p', null, h('span', { title: state[1] }, icon(state[0], 14)), isMap ? `${n} topic${n === 1 ? '' : 's'}, edited ${ago(r.updatedAt)}` : n ? `Styling and ${n} topics` : 'Styling only')),
        iconButton('more', `Actions for ${r.title}`, (e) => menu(e.currentTarget, [
          { label: isMap ? 'Open' : 'New map from this', icon: isMap ? 'edit' : 'plus', run: open }, { label: 'Rename', icon: 'edit', run: () => app.rename(r.id).catch(oops) },
          { label: 'Duplicate', icon: 'copy', run: () => app.duplicate(r.id).catch(oops) }, { label: 'Download JSON', icon: 'export', run: () => app.exportJson(r.doc) }, '-',
          { label: 'Delete', icon: 'trash', danger: true, run: () => app.remove(r.id).catch(oops) },
        ]))));
  }
  async import() { this.importAll(await pickFiles(ACCEPT, true)); }
  async importAll(files) {
    let last;
    for (const f of files) try { last = await this.app.importMap(f); } catch (e) { oops(e); }
    if (!last) return;
    if (files.length === 1 && last.kind === 'map') this.app.go(`map/${last.id}`);
    else { this.tab = last.kind; this.draw(); }
  }
  async create() {
    const { app } = this, templates = await app.templates(), name = h('input', { type: 'text', placeholder: 'What is this map about?', maxlength: 300, autofocus: true, 'aria-label': 'Title' });
    let choice = null;
    await dialog({
      title: 'New map', wide: true, body: (close) => {
        const pick = (make) => h('button', { type: 'button', class: 'theme-pick', onclick: () => { choice = make; close(true); } });
        const tile = (make, pic, label) => { const b = pick(make); b.append(pic, h('span', null, label)); return b; };
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); choice = () => STARTERS[0].build(name.value.trim()); close(true); } });
        return h('div', { class: 'stack' }, name, h('h3', null, 'Start from'), h('div', { class: 'cards small' }, STARTERS.map((s) => tile(() => s.build(name.value.trim()), thumb(s.build()), s.name))),
          h('h3', null, 'My templates'), templates.length ? h('div', { class: 'cards small' }, templates.map((r) => tile(() => r.doc, this.#thumb(r), r.title))) : h('p', { class: 'muted' }, 'Templates you save from a map appear here.'),
          button('Load template file', async () => { const [f] = await pickFiles('.json'); if (f) app.importTemplate(f).then((t) => { choice = () => t; close(true); }, oops); }, { icon: 'import' }));
      },
    });
    if (!choice) return;
    const d = choice();
    try {
      if (d.kind === 'template') await app.createFrom(d, name.value.trim());
      else { await app.saveNew(d); app.go(`map/${d.id}`); }
    } catch (e) { oops(e); }
  }
}
