// Google Drive REST client. Uses plain fetch; needs only the drive.file scope.
const API = 'https://www.googleapis.com/drive/v3', UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,appProperties,headRevisionId,modifiedTime,trashed';
const RESUMABLE = 4 * 1024 * 1024; // Google recommends resumable uploads above 5 MB

export class AuthError extends Error { name = 'AuthError'; }
export class OfflineError extends Error { name = 'OfflineError'; }
export class DriveError extends Error {
  name = 'DriveError';
  constructor(status, reason, message) {
    super(message || `Google Drive returned an error (${status}).`);
    Object.assign(this, { status, reason });
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[\\']/g, '\\$&');

export class Drive {
  /** getToken() returns a valid access token, or null when the user must reconnect. */
  constructor({ getToken, onUnauthorized = () => {}, folder = 'Mindmaps', fetch = (...a) => globalThis.fetch(...a), sleep = wait }) {
    Object.assign(this, { getToken, onUnauthorized, folder, fetch, sleep });
    this.folders = {};
  }
  reset() { this.folders = {}; }

  async request(url, { method = 'GET', headers, body, raw } = {}) {
    for (let attempt = 0; ; attempt++) {
      const token = this.getToken();
      if (!token) throw new AuthError('Sign in again to keep saving to Google Drive.');
      let res;
      try {
        res = await this.fetch(url, { method, headers: { Authorization: `Bearer ${token}`, ...headers }, body });
      } catch { throw new OfflineError('Google Drive cannot be reached.'); }
      if (res.ok) return raw ? res : res.status === 204 ? null : res.json();
      if (res.status === 401) {
        this.onUnauthorized(token);
        throw new AuthError('Sign in again to keep saving to Google Drive.');
      }
      const info = (await res.json().catch(() => ({}))).error || {};
      const reason = info.errors?.[0]?.reason || info.status || '';
      const busy = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit/i.test(reason));
      if (!busy || attempt >= 4) throw new DriveError(res.status, reason, info.message);
      await this.sleep(2 ** attempt * 600 + Math.random() * 400);
    }
  }

  /** The signed-in user. Works with drive.file, so no profile permission is needed. */
  async about() {
    const { user } = await this.request(`${API}/about?fields=user(permissionId,displayName,photoLink,emailAddress)`);
    return { id: user.permissionId, name: user.displayName, photo: user.photoLink, email: user.emailAddress };
  }

  async query(q, fields = FIELDS) {
    const out = [];
    let pageToken = '';
    do {
      const p = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: '1000', spaces: 'drive' });
      if (pageToken) p.set('pageToken', pageToken);
      const r = await this.request(`${API}/files?${p}`);
      out.push(...r.files);
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }
  list(kind) { return this.query(`appProperties has { key='kind' and value='${esc(kind)}' } and trashed=false`); }
  ofDoc(docId, kind) { return this.query(`appProperties has { key='docId' and value='${esc(docId)}' } and appProperties has { key='kind' and value='${esc(kind)}' } and trashed=false`); }

  /** Folder id for maps, templates or assets. Created on first use, found again by its marker even if renamed. */
  folderId(which) {
    this.folders[which] ||= (async () => {
      const found = await this.query(`mimeType='${FOLDER}' and appProperties has { key='folder' and value='${which}' } and trashed=false`);
      if (found[0]) return found[0].id;
      const name = { map: this.folder, template: 'Templates', asset: 'Assets' }[which];
      const parents = which === 'map' ? undefined : [await this.folderId('map')];
      const r = await this.request(`${API}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents, appProperties: { folder: which } }),
      });
      return r.id;
    })().catch((e) => { delete this.folders[which]; throw e; });
    return this.folders[which];
  }

  /** null when the file is gone or in the trash. */
  async meta(fileId) {
    try {
      const m = await this.request(`${API}/files/${fileId}?fields=${FIELDS}`);
      return m.trashed ? null : m;
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }
  async #upload(method, path, meta, blob) {
    const type = blob.type || 'application/octet-stream';
    if (blob.size > RESUMABLE) {
      const start = await this.request(`${UPLOAD}/${path}?uploadType=resumable&fields=${FIELDS}`, {
        method, raw: true, headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': type }, body: JSON.stringify(meta),
      });
      return this.request(start.headers.get('Location'), { method: 'PUT', headers: { 'Content-Type': type }, body: blob });
    }
    const b = `mindmap-${crypto.randomUUID()}`;
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, blob, `\r\n--${b}--`]);
    return this.request(`${UPLOAD}/${path}?uploadType=multipart&fields=${FIELDS}`, { method, headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body });
  }
  async create(kind, name, docId, blob, extra = {}) {
    const parents = [await this.folderId(kind)];
    return this.#upload('POST', 'files', { name, parents, appProperties: { kind, docId, ...extra } }, blob);
  }
  update(fileId, name, blob) { return this.#upload('PATCH', `files/${fileId}`, { name }, blob); }
  async json(fileId) { return this.request(`${API}/files/${fileId}?alt=media`); }
  async blob(fileId) { return (await this.request(`${API}/files/${fileId}?alt=media`, { raw: true })).blob(); }
  /** Recoverable: files go to Drive's trash, never deleted outright. */
  async trash(fileId) {
    try {
      await this.request(`${API}/files/${fileId}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
    } catch (e) { if (e.status !== 404) throw e; }
  }
  async revisions(fileId) {
    const out = [];
    let t = '';
    do {
      const r = await this.request(`${API}/files/${fileId}/revisions?fields=nextPageToken,revisions(id,modifiedTime,size)&pageSize=200${t ? `&pageToken=${t}` : ''}`);
      out.push(...r.revisions);
      t = r.nextPageToken;
    } while (t);
    return out.reverse();
  }
  revision(fileId, id) { return this.request(`${API}/files/${fileId}/revisions/${id}?alt=media`); }
}
