import test from 'node:test';
import assert from 'node:assert/strict';
import { Repo, MemoryAdapter } from '../js/storage/local.js';
import { Drive } from '../js/storage/drive.js';
import { Sync, fileName } from '../js/storage/sync.js';
import { createMap, createNode, makeTemplate } from '../js/core/model.js';

/** A small stand-in for the Drive API, driven through the real client via fetch. */
class FakeDrive {
  files = new Map(); n = 0; calls = []; fail = [];
  fetch = async (url, o = {}) => {
    const u = new URL(url), path = u.pathname;
    this.calls.push(`${o.method || 'GET'} ${path}`);
    const f = this.fail.shift();
    if (f === 'network') throw new TypeError('failed');
    if (typeof f === 'number') return this.json({ error: { message: 'x', errors: [{ reason: 'r' }] } }, f);
    const lost = f === 'lost-reply';
    const res = await this.route(u, path, o);
    if (lost) throw new TypeError('reply lost');
    return res;
  };
  json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  meta = (f) => ({ id: f.id, name: f.name, appProperties: f.appProperties, headRevisionId: f.revs?.at(-1)?.id, trashed: f.trashed });
  write(f, body) { f.revs ||= []; f.revs.push({ id: `r${++this.n}`, body }); }
  async route(u, path, o) {
    const id = path.match(/files\/([^/]+)/)?.[1], f = id && this.files.get(id);
    if (path.startsWith('/upload')) {
      const raw = await new Response(o.body).text(), b = o.headers['Content-Type'].split('boundary=')[1];
      const [meta, body] = raw.split(`--${b}`).slice(1, 3).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4, -2));
      const file = f || { id: `f${++this.n}` };
      Object.assign(file, JSON.parse(meta));
      this.write(file, body);
      this.files.set(file.id, file);
      return this.json(this.meta(file));
    }
    if (path.endsWith('/files') && o.method === 'POST') {
      const file = { id: `f${++this.n}`, ...JSON.parse(o.body) };
      this.files.set(file.id, file);
      return this.json({ id: file.id });
    }
    if (path.endsWith('/files')) {
      const q = u.searchParams.get('q'), want = [...q.matchAll(/key='(\w+)' and value='([^']+)'/g)];
      return this.json({ files: [...this.files.values()].filter((x) => !x.trashed && want.every(([, k, v]) => x.appProperties?.[k] === v)).map(this.meta) });
    }
    if (!f) return this.json({ error: {} }, 404);
    if (o.method === 'PATCH') { Object.assign(f, JSON.parse(o.body)); return this.json({ id }); }
    if (u.searchParams.get('alt') === 'media') return new Response(f.revs.at(-1).body);
    return this.json(this.meta(f));
  }
  live = (kind) => [...this.files.values()].filter((f) => !f.trashed && f.appProperties.kind === kind);
}

function device(cloud, owner = 'me') {
  const repo = new Repo(new MemoryAdapter()), events = [], auth = { token: 't' };
  const drive = new Drive({ getToken: () => auth.token, onUnauthorized: () => { auth.token = null; }, fetch: cloud.fetch, sleep: async () => {} });
  const hook = (n) => (...a) => { events.push([n, ...a]); };
  const sync = new Sync({ repo, drive, owner, delay: 1e6, hooks: { changed: hook('changed'), conflict: hook('conflict'), removed: hook('removed'), status: hook('status') } });
  const edit = async (id, text) => {
    const { doc } = await repo.get(owner, id);
    doc.roots[0].text = text;
    doc.updatedAt = new Date(Date.now() + ++clock).toISOString();
    await repo.save(owner, doc);
  };
  return { repo, drive, sync, events, auth, edit, text: async (id) => (await repo.get(owner, id))?.doc.roots[0].text };
}
let clock = 0;
const start = async () => {
  const cloud = new FakeDrive(), a = device(cloud), doc = createMap({ title: 'One' });
  await a.repo.save('me', doc);
  return { cloud, a, doc, id: doc.id };
};
const finish = (...d) => d.forEach((x) => x.sync.stop());

test('create, update, rename and open on a second device', async () => {
  const { cloud, a, id } = await start();
  assert.ok(await a.sync.flush());
  assert.equal(cloud.live('map')[0].name, 'One.mindmap.json');
  await a.edit(id, 'changed');
  await a.sync.flush();
  assert.equal(cloud.live('map').length, 1);
  assert.equal(cloud.live('map')[0].revs.length, 2);
  const b = device(cloud);
  await b.sync.pull();
  assert.equal(await b.text(id), 'changed');
  assert.equal((await b.repo.get('me', id)).dirty, false);
  finish(a, b);
});
test('assets upload before the map and download on demand', async () => {
  const { cloud, a, doc, id } = await start();
  doc.assets.pic = { name: 'p.png', mime: 'image/png', size: 3 };
  doc.roots[0].image = { asset: 'pic', w: 20, h: 20, place: 'above' };
  await a.repo.putAsset({ owner: 'me', docId: id, id: 'pic', blob: new Blob(['abc'], { type: 'image/png' }), ...doc.assets.pic });
  await a.repo.save('me', doc);
  await a.sync.flush();
  const asset = cloud.live('asset')[0];
  assert.equal(JSON.parse(cloud.live('map')[0].revs[0].body).assets.pic.driveId, asset.id);
  await a.edit(id, 'again');
  await a.sync.flush();
  assert.equal(cloud.live('asset').length, 1, 'not uploaded twice');
  const b = device(cloud);
  await b.sync.pull();
  const got = await b.sync.fetchAsset((await b.repo.get('me', id)).doc, 'pic');
  assert.equal(await got.text(), 'abc');
  assert.equal(got.type, 'image/png');
  finish(a, b);
});
test('edits on two devices keep both versions', async () => {
  const { cloud, a, id } = await start();
  await a.sync.flush();
  const b = device(cloud);
  await b.sync.pull();
  await a.edit(id, 'from A');
  await a.sync.flush();
  await b.edit(id, 'from B');
  await b.sync.push(id);
  const [, , copyId] = b.events.find((e) => e[0] === 'conflict');
  assert.equal(await b.text(id), 'from A');
  assert.equal(await b.text(copyId), 'from B');
  await b.sync.flush();
  assert.deepEqual(cloud.live('map').map((f) => f.name).sort(), ['One (conflicted copy).mindmap.json', 'One.mindmap.json']);
  finish(a, b);
});
test('a lost reply does not create a duplicate or a false conflict', async () => {
  const { cloud, a, id } = await start();
  await a.drive.folderId('map');
  cloud.fail = ['lost-reply'];
  assert.equal(await a.sync.push(id), false);
  assert.equal(a.sync.state, 'offline');
  await a.edit(id, 'later');
  assert.ok(await a.sync.flush());
  assert.equal(cloud.live('map').length, 1);
  cloud.fail = [null, 'lost-reply'];
  await a.edit(id, 'more');
  await a.sync.push(id);
  await a.edit(id, 'final');
  assert.ok(await a.sync.flush());
  assert.equal(a.events.filter((e) => e[0] === 'conflict').length, 0);
  assert.equal(JSON.parse(cloud.live('map')[0].revs.at(-1).body).roots[0].text, 'final');
  finish(a);
});
test('an expired token keeps the work and resumes after reconnecting', async () => {
  const { cloud, a, id } = await start();
  await a.sync.flush();
  await a.edit(id, 'offline edit');
  cloud.fail = [401];
  assert.equal(await a.sync.flush(), false);
  assert.equal(a.sync.state, 'reconnect');
  assert.equal((await a.repo.get('me', id)).dirty, true);
  a.auth.token = 't2';
  assert.ok(await a.sync.flush());
  assert.equal(a.sync.state, 'saved');
  finish(a);
});
test('busy responses are retried, permission errors are not', async () => {
  const { cloud, a } = await start();
  cloud.fail = [503, 429];
  assert.ok(await a.sync.flush());
  cloud.fail = [403];
  await assert.rejects(a.drive.list('map'), { name: 'DriveError', status: 403 });
  finish(a);
});
test('an edit made during an upload is not lost', async () => {
  const { cloud, a, id } = await start();
  const real = a.drive.fetch;
  a.drive.fetch = async (u, o) => {
    if (u.includes('/upload')) { a.drive.fetch = real; await a.edit(id, 'mid-upload'); }
    return real(u, o);
  };
  await a.sync.push(id);
  assert.equal((await a.repo.get('me', id)).dirty, true);
  assert.ok(await a.sync.flush());
  assert.equal(JSON.parse(cloud.live('map')[0].revs.at(-1).body).roots[0].text, 'mid-upload');
  finish(a);
});
test('deletes go to the trash and reach other devices', async () => {
  const { cloud, a, id } = await start();
  await a.sync.flush();
  const b = device(cloud);
  await b.sync.pull();
  await a.repo.remove('me', id);
  await a.sync.flush();
  assert.equal(cloud.live('map').length, 0);
  assert.equal([...cloud.files.values()].filter((f) => f.trashed).length, 1);
  assert.equal(await a.repo.get('me', id), undefined);
  await b.sync.pull();
  assert.equal(await b.repo.get('me', id), undefined);
  finish(a, b);
});
test('a map deleted elsewhere but edited here is uploaded again', async () => {
  const { cloud, a, id } = await start();
  await a.sync.flush();
  cloud.live('map')[0].trashed = true;
  await a.edit(id, 'still here');
  assert.ok(await a.sync.flush());
  assert.equal(cloud.live('map').length, 1);
  finish(a);
});
test('accounts are separate and guest maps move only when adopted', async () => {
  const repo = new Repo(new MemoryAdapter()), g = createMap({ title: 'Guest' });
  await repo.save('guest', g);
  await repo.putAsset({ owner: 'guest', docId: g.id, id: 'x', blob: new Blob(['1']) });
  await repo.save('acct1', createMap());
  assert.equal((await repo.list('acct2')).length, 0);
  await repo.adopt('guest', 'acct1', g.id);
  assert.equal((await repo.list('guest')).length, 0);
  assert.equal((await repo.list('acct1')).length, 2);
  assert.ok(await repo.asset('acct1', g.id, 'x'));
  await repo.clearOwner('acct1');
  assert.equal((await repo.list('acct1')).length, 0);
});
test('templates sync to their own folder', async () => {
  const cloud = new FakeDrive(), a = device(cloud), t = makeTemplate(createMap({ roots: [createNode('x')] }), 'My look', false).doc;
  await a.repo.save('me', t);
  await a.sync.flush();
  const f = cloud.live('template')[0];
  assert.equal(f.name, 'My look.template.json');
  assert.equal(cloud.files.get(f.parents[0]).name, 'Templates');
  assert.equal(fileName({ title: 'a/b:c', kind: 'map' }), 'a b c.mindmap.json');
  const b = device(cloud);
  await b.sync.pull();
  assert.equal((await b.repo.list('me', 'template'))[0].doc.roots, null);
  finish(a, b);
});
