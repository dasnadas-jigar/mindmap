// Images and attachments: adding, shrinking, and turning stored blobs into URLs.
import { uid } from '../core/model.js';

export const MAX_FILE = 25 * 1024 * 1024;
const MAX_SIDE = 1600, SHRINK = ['image/png', 'image/jpeg', 'image/webp'];
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
export const isImage = (f) => IMAGE_TYPES.includes(f.type);

export class Assets {
  #urls = new Map();
  /** ctx() -> { owner, sync } for whoever is signed in right now. */
  constructor(repo, ctx) { this.repo = repo; this.ctx = ctx; }

  async blob(doc, id) {
    const { owner, sync } = this.ctx();
    if (sync) return sync.fetchAsset(doc, id);
    return (await this.repo.asset(owner, doc.id, id))?.blob || null;
  }
  /** Object URL for an asset, or null when it is unavailable. */
  url(doc, id) {
    const key = `${doc.id}/${id}`;
    if (!this.#urls.has(key)) {
      const p = this.blob(doc, id).then((b) => b && URL.createObjectURL(b));
      this.#urls.set(key, p);
      p.then((u) => { if (!u) this.#urls.delete(key); }, () => this.#urls.delete(key));
    }
    return this.#urls.get(key);
  }
  release() {
    for (const p of this.#urls.values()) p.then((u) => u && URL.revokeObjectURL(u), () => {});
    this.#urls.clear();
  }
  /** Store a file for a document. Returns { id, meta, w, h }; w and h only for images. */
  async add(doc, file) {
    if (file.size > MAX_FILE) throw new Error(`"${file.name}" is larger than 25 MB. Add it as a link instead.`);
    let blob = file, size = null;
    if (isImage(file)) {
      size = await imageSize(file).catch(() => { throw new Error(`"${file.name || 'This image'}" could not be read as an image.`); });
      const big = Math.max(size.w, size.h);
      if (big > MAX_SIDE && SHRINK.includes(file.type)) {
        const k = MAX_SIDE / big, small = await shrink(file, Math.round(size.w * k), Math.round(size.h * k));
        if (small && small.size < file.size) blob = small;
      }
    }
    const id = uid(), meta = { name: file.name || 'Pasted image.png', mime: blob.type || 'application/octet-stream', size: blob.size };
    await this.repo.putAsset({ owner: this.ctx().owner, docId: doc.id, id, blob, ...meta });
    return { id, meta, ...size };
  }
}

async function imageSize(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { w: img.naturalWidth || 300, h: img.naturalHeight || 200 };
  } finally { URL.revokeObjectURL(url); }
}
async function shrink(file, w, h) {
  const bmp = await createImageBitmap(file, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  return c.convertToBlob({ type: file.type, quality: 0.88 });
}
export function blobToDataUrl(blob) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}
