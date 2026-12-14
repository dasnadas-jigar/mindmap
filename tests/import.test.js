import test from 'node:test';
import assert from 'node:assert/strict';
import { dataUrlToBlob, fromJson, fromMup } from '../js/io/import.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('embedded data is decoded', async () => {
  const b = dataUrlToBlob(PNG);
  assert.equal(b.type, 'image/png');
  assert.deepEqual([...new Uint8Array(await b.arrayBuffer())], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(await dataUrlToBlob('data:text/plain;charset=utf-8;base64,aGk=').text(), 'hi');
  assert.equal(await dataUrlToBlob('data:text/plain;charset=utf-8,a%20b').text(), 'a b');
  assert.equal(dataUrlToBlob('https://example.com'), null);
});
test('JSON with embedded assets', async () => {
  const { doc, blobs } = fromJson({ roots: [{ text: 'A', image: { asset: 'i', w: 20, h: 20 } }], assets: { i: { name: 'a.png', driveId: 'old' } }, assetData: { i: PNG, ghost: PNG } });
  assert.deepEqual([...blobs.keys()], ['i']);
  assert.deepEqual(doc.assets.i, { name: 'a.png', mime: 'image/png', size: 8 });
});
test('MindMup files keep sides, links, images and connections', () => {
  const { doc, blobs } = fromMup({
    id: 'root', formatVersion: 3, ideas: { 1: { id: 1, title: 'Root', ideas: {
      2: { id: 3, title: 'Second' }, 1: { id: 2, title: 'First https://example.com/x', attr: { style: { background: '#FC0' }, icon: { url: PNG, width: 40, height: 30, position: 'left' } } }, '-1': { id: 4, title: 'Left', attr: { collapsed: true } } } } },
    links: [{ ideaIdFrom: 2, ideaIdTo: 4 }, { ideaIdFrom: 2, ideaIdTo: 99 }],
  });
  const [a, b, c] = doc.roots[0].children;
  assert.deepEqual([a.text, a.link, a.style.fill, a.image.place, a.side], ['First', 'https://example.com/x', '#ffcc00', 'left', 'right']);
  assert.equal(b.text, 'Second');
  assert.deepEqual([c.side, c.collapsed], ['left', true]);
  assert.equal(blobs.size, 1);
  assert.equal(doc.connectors.length, 1);
});
