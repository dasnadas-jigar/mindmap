// Start-up, routing, accounts, and everything that touches stored documents.
import { h, $, download } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { toast, oops, dialog, confirm, ask, menu } from './ui/ui.js';
import { openRepo } from './storage/local.js';
import { Drive } from './storage/drive.js';
import { Auth } from './storage/auth.js';
import { Sync, copyAssets, fileName } from './storage/sync.js';
import { Assets } from './storage/assets.js';
import { createMap, cloneDoc, makeTemplate, applyStyling, normalizeDoc, uid } from './core/model.js';
import { welcomeMap } from './core/starters.js';
import { toJson } from './io/export.js';
import { importFile } from './io/import.js';
import { EditorView } from './editor/view.js';
import { Dashboard } from './panels/dashboard.js';
import { APP_NAME, DRIVE_FOLDER } from './config.js';

const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const stamp = (doc) => Object.assign(doc, { updatedAt: new Date().toISOString() });

class App {
  owner = 'guest'; account = null; sync = null; state = 'idle'; buttons = []; accountButtons = [];

  /** 'light', 'dark' or null to follow the system. */
  setMode(m) { ls.set('mindmap.mode', m); this.#mode(m); }
  #mode(m) { if (m === 'light' || m === 'dark') document.documentElement.dataset.mode = m; else delete document.documentElement.dataset.mode; }
  mode() { return ls.get('mindmap.mode') || null; }

  async start() {
    this.#mode(this.mode());
    const { repo, persistent } = await openRepo();
    Object.assign(this, { repo, persistent });
    this.auth = new Auth();
    this.drive = new Drive({ getToken: () => this.auth.current(), onUnauthorized: (t) => this.auth.invalidate(t), folder: DRIVE_FOLDER });
    this.assets = new Assets(repo, () => ({ owner: this.owner, sync: this.sync }));
    this.home = $('#home');
    this.page = $('#editor');
    this.view = new EditorView(this.page, this);
    this.dash = new Dashboard(this.home, this);
    const acc = ls.get('mindmap.account');
    if (acc?.id) this.#useAccount(acc);
    this.channel = new BroadcastChannel('mindmap');
    this.channel.onmessage = (e) => this.#fromOtherTab(e.data);

    addEventListener('hashchange', () => this.route().catch(oops));
    addEventListener('online', () => this.sync?.flush());
    addEventListener('beforeunload', (e) => { if (this.view.ed.editing || this.pending) { this.view.ed.commitEdit(); this.flush(); e.preventDefault(); } });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { this.view.ed.commitEdit(); this.#rememberView(); this.flush().then(() => this.auth.current() && this.sync?.flush()); } else if (this.auth.current()) this.sync?.pull();
    });

    if (this.owner === 'guest' && !ls.get('mindmap.welcomed') && !(await repo.list('guest')).length) {
      const w = welcomeMap();
      await repo.save('guest', w);
      ls.set('mindmap.welcomed', 1);
      if (!location.hash || location.hash === '#/') history.replaceState(null, '', `#/map/${w.id}`);
    }
    await this.route();
    this.#paint();
  }

  // ---------- routing ----------
  go(path) { if (location.hash === `#/${path}`) this.route().catch(oops); else location.hash = `/${path}`; }
  async route() {
    const id = location.hash.match(/^#\/map\/([\w-]+)$/)?.[1], { ed } = this.view;
    this.view.endShow?.();
    document.body.classList.remove('zen');
    if (ed.doc && ed.doc.id !== id) { ed.commitEdit(); this.#rememberView(); await this.flush(); }
    const rec = id && (await this.repo.get(this.owner, id));
    if (id && (!rec || rec.deleted || rec.kind !== 'map')) {
      toast('That map is not here. It may belong to another account or have been deleted.');
      history.replaceState(null, '', '#/');
    }
    const open = !!rec && !rec.deleted && rec.kind === 'map';
    this.home.hidden = open;
    this.page.hidden = !open;
    if (open) {
      if (ed.doc?.id !== id) { this.assets.release(); ed.open(rec.doc, (ls.get('mindmap.views') || {})[id]); }
      document.title = `${rec.title} · ${APP_NAME}`;
      ed.viewport.focus({ preventScroll: true });
      this.view.tips();
    } else {
      if (ed.doc) ed.close();
      this.assets.release();
      document.title = APP_NAME;
      await this.dash.draw();
    }
  }
  #rememberView() {
    const { ed } = this.view;
    if (!ed.doc || ed.locked) return;
    const { [ed.doc.id]: _, ...rest } = ls.get('mindmap.views') || {};
    ls.set('mindmap.views', Object.fromEntries([...Object.entries(rest).slice(-40), [ed.doc.id, { ...ed.r.view, w: ed.viewport.clientWidth }]]));
  }

  // ---------- saving ----------
  saveSoon(doc) {
    this.pending = doc;
    document.title = `${doc.title} · ${APP_NAME}`;
    this.#setLocal('saving');
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.flush(), 300);
  }
  /** Write waiting edits to this device now. */
  async flush() {
    clearTimeout(this.saveT);
    const doc = this.pending;
    if (!doc) return this.writing;
    this.pending = null;
    const { owner } = this;
    this.writing = this.repo.save(owner, doc).then(() => {
      if (!this.asked) { this.asked = true; navigator.storage?.persist?.(); }
      this.channel.postMessage({ type: 'saved', owner, id: doc.id });
      if (owner === this.owner) this.sync?.schedule(doc.id);
      if (!this.pending) this.#setLocal('idle');
    }, (e) => { this.pending ||= doc; this.#setLocal('failed'); oops(new Error(`This device could not save your change (${e.message}). Export a copy to be safe.`)); });
    return this.writing;
  }
  async saveNew(doc) {
    await this.repo.save(this.owner, doc);
    this.channel.postMessage({ type: 'saved', owner: this.owner, id: doc.id });
    this.sync?.schedule(doc.id, 200);
    if (!this.home.hidden) this.dash.draw();
    return doc;
  }
  copyAssets(src, docId, map) { return copyAssets(this.repo, this.owner, src, docId, map, (m, id) => this.assets.blob(src, id)); }

  // ---------- maps and templates ----------
  async templates() { return (await this.repo.list(this.owner, 'template')).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)); }
  async saveTemplate(doc, title, includeNodes) {
    const { doc: t, assetMap } = makeTemplate(doc, title, includeNodes);
    await this.copyAssets(doc, t.id, assetMap);
    return this.saveNew(t);
  }
  async updateTemplate(old, from) {
    const { doc: t, assetMap } = makeTemplate(from, old.title, !!old.roots);
    Object.assign(t, { id: old.id, createdAt: old.createdAt });
    await this.copyAssets(from, t.id, assetMap);
    await this.saveNew(t);
    toast(`"${old.title}" now matches this map.`);
  }
  /** New map from a template: its nodes when included, always its look. */
  async createFrom(t, title = '') {
    let doc, assetMap;
    if (t.roots) {
      ({ doc, assetMap } = cloneDoc(t, { kind: 'map', title: title || t.title }));
      if (title) doc.roots[0].text = title;
    } else {
      doc = createMap({ title: title || 'Untitled map' });
      applyStyling(doc, t);
      assetMap = new Map();
      const bg = t.backgroundImage;
      if (bg) { const id = uid(); assetMap.set(bg.asset, id); doc.assets[id] = { ...t.assets[bg.asset], driveId: undefined }; doc.backgroundImage = { ...bg, asset: id }; }
    }
    await this.copyAssets(t, doc.id, assetMap);
    await this.saveNew(doc);
    this.go(`map/${doc.id}`);
  }
  /** Copy a template's background image into a map. Returns what to set, or null. */
  async borrowBackground(t, doc) {
    const bg = t.backgroundImage;
    if (!bg) return null;
    const id = uid(), { name, mime, size } = t.assets[bg.asset];
    await this.copyAssets(t, doc.id, new Map([[bg.asset, id]]));
    return { id, meta: { name, mime, size }, opacity: bg.opacity };
  }
  async #store({ doc, blobs }) {
    for (const [id, blob] of blobs) await this.repo.putAsset({ owner: this.owner, docId: doc.id, id, blob, ...doc.assets[id] });
    return this.saveNew(stamp(normalizeDoc(doc)));
  }
  async importMap(file) { return this.#store(await importFile(file)); }
  /** A template file, or any map file (its look is used). */
  async importTemplate(file) {
    const { doc, blobs } = await importFile(file);
    if (doc.kind === 'template') return this.#store({ doc, blobs });
    const { doc: t, assetMap } = makeTemplate(doc, doc.title, false);
    return this.#store({ doc: t, blobs: new Map([...assetMap].filter(([a]) => blobs.has(a)).map(([a, b]) => [b, blobs.get(a)])) });
  }
  async exportJson(doc) {
    try {
      const { json, missing } = await toJson(doc, this.assets);
      download(new Blob([json], { type: 'application/json' }), fileName(doc));
      if (missing.length) toast(`Not included because they are not downloaded: ${missing.join(', ')}. Connect to Google Drive and export again.`, { ms: 9000 });
    } catch (e) { oops(e); }
  }
  async rename(id) {
    const r = await this.repo.get(this.owner, id), title = await ask('Rename', { value: r.title, label: 'Name' });
    if (!title || title === r.title) return;
    const now = await this.repo.get(this.owner, id);
    now.doc.title = title;
    await this.saveNew(stamp(now.doc));
  }
  async duplicate(id) {
    const r = await this.repo.get(this.owner, id), { doc, assetMap } = cloneDoc(r.doc, { title: `${r.title} (copy)` });
    await this.copyAssets(r.doc, doc.id, assetMap);
    await this.saveNew(doc);
    return doc.id;
  }
  async remove(id) {
    const r = await this.repo.get(this.owner, id);
    const ok = await confirm(`Delete "${r.title}"?`, this.sync ? 'It moves to the trash in your Google Drive, where you can restore it for 30 days.' : 'It is stored only in this browser, so this cannot be undone. Download the JSON first if you might need it.', 'Delete');
    if (!ok) return;
    await this.repo.remove(this.owner, id);
    this.channel.postMessage({ type: 'saved', owner: this.owner, id });
    this.sync?.push(id);
    if (!this.home.hidden) this.dash.draw();
  }
  async openLinked(id) {
    const r = await this.repo.get(this.owner, id);
    if (r && !r.deleted) this.go(`map/${id}`);
    else toast('The linked map is not in this account, or it was deleted.');
  }

  // ---------- account ----------
  #useAccount(acc) {
    this.sync?.stop();
    this.drive.reset();
    this.account = acc;
    this.owner = acc?.id || 'guest';
    this.sync = null;
    if (acc) {
      this.sync = new Sync({
        repo: this.repo, drive: this.drive, owner: acc.id, lock: navigator.locks ? (name, fn) => navigator.locks.request(name, fn) : undefined,
        hooks: {
          flush: async (id) => { if (this.pending?.id === id) await this.flush(); await this.writing; },
          changed: (id) => this.#reload(id, 'Updated with changes from another device.'),
          conflict: (id, copy) => {
            toast('This map was also changed on another device. Your version was kept as a "conflicted copy".', { ms: 12000 });
            if (this.view.ed.doc?.id === id) { this.view.ed.editing = null; this.view.ed.close(); this.go(`map/${copy}`); }
          },
          removed: (id) => { if (this.view.ed.doc?.id === id) { toast('This map was deleted on another device.'); this.go(''); } },
          listChanged: () => { if (!this.home.hidden) this.dash.draw(); },
          status: (s, e) => { this.state = s; this.error = e; this.#paint(); },
        },
      });
      this.state = this.sync.state = this.auth.current() ? 'saving' : 'reconnect';
    }
    this.#paint();
  }
  async signIn() {
    if (!this.auth.configured) {
      return dialog({
        title: 'Google Drive is not set up yet', body: h('div', { class: 'stack' }, h('p', null, 'The site owner needs to add a Google Client ID before anyone can sign in. It is free and takes about five minutes.'), h('p', null, 'Follow "Connect Google Drive" in README.md, then paste the ID into ', h('code', null, 'js/config.js'), '.'), h('p', { class: 'muted' }, 'Everything else works without it. Your maps are saved in this browser.')),
        actions: [{ label: 'OK', value: true, kind: 'primary' }],
      });
    }
    try {
      await this.auth.signIn(this.account?.email);
      const acc = await this.drive.about();
      if (acc.id !== this.owner) {
        await this.flush();
        if (this.view.ed.doc) { this.view.ed.close(); }
        this.#useAccount(acc);
        ls.set('mindmap.account', acc);
        this.channel.postMessage({ type: 'account' });
        this.go('');
      } else { this.account = acc; ls.set('mindmap.account', acc); this.drive.reset(); }
      await this.sync.pull();
      await this.#offerGuestMaps();
    } catch (e) { if (!e.cancelled) oops(e); }
  }
  async #offerGuestMaps() {
    const guest = await this.repo.list('guest');
    if (!guest.length) return;
    const n = guest.length;
    const ok = await dialog({
      title: `Move ${n} ${n === 1 ? 'map' : 'items'} to your Google Drive?`, body: h('div', { class: 'stack' }, h('p', null, 'These were made in this browser before you signed in:'), h('ul', null, guest.slice(0, 8).map((r) => h('li', null, r.title)), n > 8 && h('li', null, `and ${n - 8} more`))),
      actions: [{ label: 'Leave them here', value: false }, { label: 'Move to Drive', value: true, kind: 'primary' }],
    });
    if (!ok) return;
    for (const r of guest) { await this.repo.adopt('guest', this.owner, r.id); this.sync.schedule(r.id, 200); }
    this.dash.draw();
  }
  async signOut() {
    await this.flush();
    const synced = this.auth.current() ? await this.sync.flush() : !(await this.repo.everything(this.owner)).some((r) => r.dirty);
    if (!synced && !(await confirm('Some changes are not in Google Drive yet', 'Signing out removes this account\'s maps from this browser, including changes that have not been uploaded. Reconnect first to keep them.', 'Sign out and lose changes'))) return;
    const { owner } = this;
    this.view.ed.close();
    this.#useAccount(null);
    await this.repo.clearOwner(owner);
    this.auth.signOut();
    ls.set('mindmap.account', null);
    this.channel.postMessage({ type: 'account' });
    this.go('');
    toast(synced ? 'Signed out. Your maps are safe in Google Drive.' : 'Signed out. Changes that had not been uploaded were removed.');
  }

  // ---------- keeping the screen current ----------
  async #reload(id, message) {
    const { ed } = this.view;
    if (ed.doc?.id !== id || this.pending || ed.editing || ed.locked) return;
    const r = await this.repo.get(this.owner, id);
    if (!r || r.updatedAt === ed.doc.updatedAt) return;
    const { primary } = ed, view = { ...ed.r.view };
    ed.open(r.doc, view);
    if (ed.index.has(primary)) ed.select([primary], primary, { reveal: false });
    if (message) toast(message);
  }
  #fromOtherTab(m) {
    if (m.type === 'account') return location.reload();
    if (m.owner !== this.owner) return;
    this.#reload(m.id);
    if (!this.home.hidden) this.dash.draw();
  }
  #setLocal(s) { this.local = s; this.#paint(); }
  /** [icon, label, tone] for the save status. */
  #label() {
    if (this.local === 'failed') return ['cloud-off', 'Not saved', 'bad'];
    if (!this.sync) return ['device', this.local === 'saving' ? 'Saving…' : 'Saved on this device', ''];
    if (this.state === 'reconnect') return ['cloud-off', 'Reconnect to Drive', 'warn'];
    if (this.state === 'offline') return ['cloud-off', 'Offline, saved on this device', 'warn'];
    if (this.state === 'error') return ['cloud-off', 'Drive problem', 'bad'];
    return this.local === 'saving' || this.state === 'saving' ? ['cloud', 'Saving…', ''] : ['cloud', 'Saved to Drive', 'good'];
  }
  #paint() {
    const [ic, label, tone] = this.#label();
    for (const b of this.buttons) {
      b.className = `status ${tone}`;
      b.title = label;
      if (b.lastChild?.textContent !== label) b.replaceChildren(icon(ic, 16), h('span', null, label));
    }
    for (const b of this.accountButtons) {
      const a = this.account;
      b.className = a ? 'avatar' : 'btn';
      b.setAttribute('aria-label', a ? `Account: ${a.name}` : 'Sign in');
      b.replaceChildren(a ? (a.photo ? h('img', { src: a.photo, alt: '', referrerpolicy: 'no-referrer' }) : (a.name || '?')[0].toUpperCase()) : h('span', null, 'Sign in'));
    }
  }
  statusButton() {
    const b = h('button', { type: 'button', class: 'status', 'aria-live': 'polite', onclick: () => {
      if (!this.sync || this.state === 'reconnect') return this.signIn();
      if (this.state === 'error') toast(`Google Drive said: ${this.error?.message} Your work is safe on this device.`, { action: { label: 'Try again', run: () => this.sync.flush() }, ms: 10000 });
      else this.flush().then(() => this.sync.pull());
    } });
    this.buttons.push(b);
    return b;
  }
  accountButton() {
    const b = h('button', { type: 'button', onclick: () => (this.account ? menu(b, [{ heading: this.account.email || this.account.name }, this.state === 'reconnect' ? { label: 'Reconnect', icon: 'cloud', run: () => this.signIn() } : { label: 'Sync now', icon: 'cloud', run: () => this.sync.pull() }, { label: 'Sign out', icon: 'back', run: () => this.signOut().catch(oops) }]) : this.signIn()) });
    this.accountButtons.push(b);
    return b;
  }
}

const app = new App();
app.start().catch((e) => { console.error(e); document.body.append(h('p', { class: 'fatal' }, `Mindmap could not start: ${e.message}. Reload the page to try again.`)); });
