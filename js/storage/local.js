// Everything is saved on this device first. Records are kept apart per owner ('guest' or a Google account id).

/** IndexedDB key-value adapter. Values are read by key or key prefix; update() is one atomic transaction. */
export class IdbAdapter {
  constructor(name = 'mindmap') { this.name = name; }
  #open() {
    this.db ||= new Promise((ok, fail) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => ['docs', 'assets', 'meta'].forEach((s) => r.result.createObjectStore(s));
      r.onsuccess = () => {
        r.result.onversionchange = () => r.result.close();
        ok(r.result);
      };
      r.onerror = () => fail(r.error);
    });
    return this.db;
  }
  async #tx(store, mode, fn) {
    const db = await this.#open();
    return new Promise((ok, fail) => {
      const tx = db.transaction(store, mode);
      let out;
      fn(tx.objectStore(store), (v) => { out = v; });
      tx.oncomplete = () => ok(out);
      tx.onerror = tx.onabort = () => fail(tx.error || new Error('Could not save on this device.'));
    });
  }
  get(store, key) { return this.#tx(store, 'readonly', (s, ret) => { const r = s.get(key); r.onsuccess = () => ret(r.result); }); }
  put(store, key, value) { return this.#tx(store, 'readwrite', (s) => { s.put(value, key); }); }
  del(store, key) { return this.#tx(store, 'readwrite', (s) => { s.delete(key); }); }
  all(store, prefix) { return this.#tx(store, 'readonly', (s, ret) => { const r = s.getAll(IDBKeyRange.bound(prefix, prefix + '￿')); r.onsuccess = () => ret(r.result); }); }
  clear(store, prefix) { return this.#tx(store, 'readwrite', (s) => { s.delete(IDBKeyRange.bound(prefix, prefix + '￿')); }); }
  /** fn gets the current value and returns the next one; undefined leaves it unchanged. */
  update(store, key, fn) {
    return this.#tx(store, 'readwrite', (s, ret) => {
      const r = s.get(key);
      r.onsuccess = () => {
        const next = fn(r.result);
        if (next !== undefined) s.put(next, key);
        ret(next === undefined ? r.result : next);
      };
    });
  }
}

/** Same interface in memory: for tests, and as a fallback when the browser blocks storage. */
export class MemoryAdapter {
  constructor() { this.m = { docs: new Map(), assets: new Map(), meta: new Map() }; }
  #copy(v) { return v && v.blob ? { ...v } : structuredClone(v); }
  async get(s, k) { return this.#copy(this.m[s].get(k)); }
  async put(s, k, v) { this.m[s].set(k, this.#copy(v)); }
  async del(s, k) { this.m[s].delete(k); }
  async all(s, p) { return [...this.m[s]].filter(([k]) => k.startsWith(p)).map(([, v]) => this.#copy(v)); }
  async clear(s, p) { for (const k of [...this.m[s].keys()]) if (k.startsWith(p)) this.m[s].delete(k); }
  async update(s, k, fn) {
    const cur = this.#copy(this.m[s].get(k)), next = fn(cur);
    if (next === undefined) return cur;
    this.m[s].set(k, this.#copy(next));
    return next;
  }
}

/**
 * Documents and their binary assets.
 * Record: { owner, id, kind, title, updatedAt, doc, seq, dirty, fileId, rev, pushing, deleted }
 */
export class Repo {
  constructor(db) { this.db = db; }
  #k(owner, id) { return `${owner}/${id}`; }
  get(owner, id) { return this.db.get('docs', this.#k(owner, id)); }
  async list(owner, kind) { return (await this.db.all('docs', `${owner}/`)).filter((r) => !r.deleted && (!kind || r.kind === kind)); }
  everything(owner) { return this.db.all('docs', `${owner}/`); }
  update(owner, id, fn) { return this.db.update('docs', this.#k(owner, id), fn); }

  /** Save a user edit. seq lets sync notice edits made while an upload was running. */
  save(owner, doc) {
    return this.update(owner, doc.id, (r) => ({
      ...r, owner, id: doc.id, kind: doc.kind, title: doc.title, updatedAt: doc.updatedAt, doc, seq: (r?.seq || 0) + 1, dirty: true,
    }));
  }
  /** Store what Drive has. */
  saveRemote(owner, doc, { fileId, rev }) {
    return this.update(owner, doc.id, (r) => ({
      owner, id: doc.id, kind: doc.kind, title: doc.title, updatedAt: doc.updatedAt, doc, seq: (r?.seq || 0) + 1, dirty: false, fileId, rev, pushing: null,
    }));
  }
  /** Signed-in deletes leave a marker until Drive has been told. Guest deletes are immediate. */
  async remove(owner, id) {
    const r = await this.get(owner, id);
    if (!r) return;
    if (owner === 'guest') await this.purge(owner, id);
    else await this.update(owner, id, (x) => x && { ...x, deleted: true, dirty: true });
  }
  async purge(owner, id) {
    await this.db.del('docs', this.#k(owner, id));
    await this.db.clear('assets', `${owner}/${id}/`);
  }
  async clearOwner(owner) {
    await this.db.clear('docs', `${owner}/`);
    await this.db.clear('assets', `${owner}/`);
  }

  // Assets: { owner, docId, id, blob, name, mime, size, driveId }
  asset(owner, docId, id) { return this.db.get('assets', `${owner}/${docId}/${id}`); }
  putAsset(a) { return this.db.put('assets', `${a.owner}/${a.docId}/${a.id}`, a); }
  assets(owner, docId) { return this.db.all('assets', `${owner}/${docId}/`); }

  /** Hand a document to another owner (guest to account), with its assets. */
  async adopt(from, to, id) {
    const r = await this.get(from, id);
    if (!r) return;
    for (const a of await this.assets(from, id)) await this.putAsset({ ...a, owner: to, driveId: undefined });
    await this.save(to, r.doc);
    await this.purge(from, id);
  }
  meta(key) { return this.db.get('meta', key); }
  setMeta(key, value) { return this.db.put('meta', key, value); }
}

/** Use IndexedDB, or memory when the browser refuses (some private modes). */
export async function openRepo() {
  const idb = new IdbAdapter();
  try {
    await idb.get('meta', 'probe');
    return { repo: new Repo(idb), persistent: true };
  } catch {
    return { repo: new Repo(new MemoryAdapter()), persistent: false };
  }
}
