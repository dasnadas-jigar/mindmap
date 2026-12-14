// Keeps the local store and Google Drive in step for one signed-in owner.
import { cloneDoc, normalizeDoc } from '../core/model.js';

const strip = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
export const fileName = (doc) => `${strip(doc.title)}.${doc.kind === 'template' ? 'template' : 'mindmap'}.json`;
const jsonBlob = (doc) => new Blob([JSON.stringify(doc)], { type: 'application/json' });

/**
 * hooks: flush(id)            write any unsaved editor state before a conflict is handled
 *        changed(id)          the stored document was replaced by the Drive version
 *        conflict(id, copyId) the local version was kept as a copy
 *        removed(id)          the document was deleted on another device
 *        listChanged()        titles, documents or sync marks changed
 *        status(state, error) saved | saving | offline | reconnect | error
 */
export class Sync {
  constructor({ repo, drive, owner, hooks = {}, delay = 2000, lock = (_, fn) => fn() }) {
    Object.assign(this, { repo, drive, owner, hooks, delay, lock, stopped: false, state: 'saved' });
    this.timers = new Map();
    this.chain = new Map();
  }
  #hook(name, ...a) { return this.stopped && name !== 'flush' ? undefined : this.hooks[name]?.(...a); }
  #status(s, err) { this.state = s; this.#hook('status', s, err); }
  stop() {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    clearTimeout(this.retry);
    this.timers.clear();
  }

  /** Upload soon; repeated calls restart the wait. */
  schedule(id, delay = this.delay) {
    if (this.stopped) return;
    clearTimeout(this.timers.get(id));
    if (this.state !== 'reconnect' && this.state !== 'offline') this.#status('saving');
    this.timers.set(id, setTimeout(() => { this.timers.delete(id); this.push(id); }, delay));
  }
  /** Upload one document now. One at a time per document; never throws. */
  push(id) {
    const run = (this.chain.get(id) || Promise.resolve()).then(() => this.#guard(() => this.lock(`mindmap:${id}`, () => this.#push(id))));
    this.chain.set(id, run);
    return run;
  }
  async #guard(fn) {
    if (this.stopped) return false;
    try {
      this.#status('saving');
      await fn();
      if (!this.timers.size) this.#status('saved');
      this.#hook('listChanged');
      return true;
    } catch (e) {
      const state = { AuthError: 'reconnect', OfflineError: 'offline' }[e.name] || 'error';
      this.#status(state, e);
      if (state !== 'reconnect' && !this.stopped) {
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.flush(), state === 'offline' ? 20_000 : 60_000);
      }
      return false;
    }
  }
  /** Upload everything that is waiting. */
  async flush() {
    if (this.stopped) return true;
    const waiting = (await this.repo.everything(this.owner)).filter((r) => r.dirty);
    for (const r of waiting) {
      clearTimeout(this.timers.get(r.id));
      this.timers.delete(r.id);
      if (!(await this.push(r.id)) && this.state !== 'error') return false;
    }
    return !(await this.repo.everything(this.owner)).some((r) => r.dirty);
  }

  async #push(id) {
    const { repo, drive, owner } = this;
    let rec = await repo.get(owner, id);
    if (!rec?.dirty) return;
    if (rec.deleted) {
      for (const f of await drive.ofDoc(id, 'asset')) await drive.trash(f.id);
      for (const f of rec.fileId ? [{ id: rec.fileId }] : await drive.ofDoc(id, rec.kind)) await drive.trash(f.id);
      await repo.purge(owner, id);
      return;
    }
    let meta = rec.fileId ? await drive.meta(rec.fileId) : null;
    // A create whose reply was lost leaves a file behind: find it rather than making a second one.
    if (!meta && rec.pushing) [meta = null] = await drive.ofDoc(id, rec.kind);
    if (meta && meta.headRevisionId !== rec.rev) {
      const remote = normalizeDoc(await drive.json(meta.id));
      const ours = remote.updatedAt === rec.pushing || remote.updatedAt === rec.doc.updatedAt;
      if (!ours) return this.#conflict(id, remote, meta);
    }
    if (!meta) for (const a of await repo.assets(owner, id)) if (a.driveId && !(await drive.meta(a.driveId))) await repo.putAsset({ ...a, driveId: undefined });

    const doc = await this.#withAssets(rec.doc, !meta);
    const { seq } = rec;
    await repo.update(owner, id, (r) => r && { ...r, pushing: doc.updatedAt });
    const saved = meta ? await drive.update(meta.id, fileName(doc), jsonBlob(doc)) : await drive.create(rec.kind, fileName(doc), id, jsonBlob(doc));
    rec = await repo.update(owner, id, (r) => r && { ...r, fileId: saved.id, rev: saved.headRevisionId, pushing: null, dirty: r.deleted || r.seq !== seq });
    if (rec?.dirty) this.schedule(id);
  }
  /** Upload new assets first, so the JSON never points at something that is not there yet. */
  async #withAssets(doc, verify) {
    const out = structuredClone(doc);
    for (const [aid, a] of Object.entries(out.assets)) {
      const local = await this.repo.asset(this.owner, doc.id, aid);
      if (local?.driveId) a.driveId = local.driveId;
      else if (local && (verify || !a.driveId)) {
        const f = await this.drive.create('asset', strip(a.name), doc.id, local.blob, { assetId: aid });
        await this.repo.putAsset({ ...local, driveId: f.id });
        a.driveId = f.id;
      }
    }
    return out;
  }
  /** Both sides changed: Drive's version keeps its place and the local one becomes a copy. */
  async #conflict(id, remote, meta) {
    const { repo, owner } = this;
    await this.hooks.flush?.(id);
    const rec = await repo.get(owner, id);
    if (!rec || rec.deleted) return;
    const copyId = await this.copy(rec.doc, { title: `${rec.doc.title} (conflicted copy)` });
    await repo.saveRemote(owner, { ...remote, id }, { fileId: meta.id, rev: meta.headRevisionId });
    await this.#hook('conflict', id, copyId);
    this.schedule(copyId, 0);
  }
  /** Duplicate a document with its assets inside the store. Returns the new id. */
  async copy(src, props) {
    const { doc, assetMap } = cloneDoc(src, props);
    await copyAssets(this.repo, this.owner, src, doc.id, assetMap, (a, id) => this.fetchAsset(src, id, a));
    await this.repo.save(this.owner, doc);
    return doc.id;
  }

  /** An asset's blob: from this device, else downloaded and kept. */
  async fetchAsset(doc, aid, meta = doc.assets[aid]) {
    const have = await this.repo.asset(this.owner, doc.id, aid);
    if (have) return have.blob;
    if (!meta?.driveId) return null;
    const blob = new Blob([await this.drive.blob(meta.driveId)], { type: meta.mime });
    await this.repo.putAsset({ owner: this.owner, docId: doc.id, id: aid, blob, ...meta });
    return blob;
  }

  /** Bring this device up to date with Drive, then send local changes. */
  pull() {
    return this.#guard(async () => {
      const { repo, drive, owner } = this;
      const files = [...(await drive.list('map')), ...(await drive.list('template'))];
      const local = new Map((await repo.everything(owner)).map((r) => [r.id, r]));
      const seen = new Set(), todo = [];
      for (const f of files) {
        const id = f.appProperties?.docId;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const r = local.get(id);
        if (!r || (!r.dirty && r.rev !== f.headRevisionId)) todo.push(f);
      }
      const work = async () => {
        for (let f = todo.pop(); f && !this.stopped; f = todo.pop()) {
          const id = f.appProperties.docId;
          let doc;
          try { doc = { ...normalizeDoc(await drive.json(f.id)), id }; } catch (e) {
            if (['AuthError', 'OfflineError', 'DriveError'].includes(e.name)) throw e;
            continue; // not readable as a map: leave the file alone
          }
          await this.hooks.flush?.(id);
          const r = await repo.get(owner, id);
          if (r?.dirty) continue; // edited meanwhile: push() will sort it out
          await repo.saveRemote(owner, doc, { fileId: f.id, rev: f.headRevisionId });
          await this.#hook('changed', id);
        }
      };
      await Promise.all([work(), work(), work(), work()]);
      for (const r of local.values()) {
        if (seen.has(r.id) || r.dirty || !r.fileId || (await drive.meta(r.fileId))) continue;
        if ((await repo.get(owner, r.id))?.dirty) continue;
        await repo.purge(owner, r.id);
        await this.#hook('removed', r.id);
      }
      this.#hook('listChanged');
    }).then((ok) => ok && this.flush());
  }
}

/** Copy asset blobs to another document. get(meta, id) supplies blobs that are not stored locally. */
export async function copyAssets(repo, owner, src, docId, assetMap, get = () => null, toOwner = owner) {
  for (const [from, id] of assetMap) {
    const meta = src.assets[from], blob = (await repo.asset(owner, src.id, from))?.blob || (await get(meta, from));
    if (!blob) throw new Error(`"${meta?.name || 'An image'}" has not been downloaded yet. Connect to Google Drive and try again.`);
    await repo.putAsset({ owner: toOwner, docId, id, blob, name: meta.name, mime: meta.mime, size: meta.size });
  }
}
