import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/core/model.js';
import { History } from '../js/core/history.js';
import { THEMES, resolveStyles, cleanTheme } from '../js/core/themes.js';
import { contrast } from '../js/core/color.js';
import { buildScene, estimateSize, thumbnail } from '../js/core/scene.js';
import { STARTERS, welcomeMap, previewDoc } from '../js/core/starters.js';
import { matches } from '../js/core/rules.js';

const tree = (text, props) => M.createMap({ roots: M.textToNodes(text), ...props });
const shape = (doc) => M.nodesToText(doc.roots);
const at = (doc, text) => { let r; M.walk(doc.roots, (n) => { if (n.text === text) r = n; }); return r; };

test('insert, insertParent and remove', () => {
  const d = tree('A\n\tB\n\tC');
  M.insert(d, M.createNode('X'), d.roots[0].id, 1);
  assert.equal(shape(d), 'A\n\tB\n\tX\n\tC\n');
  M.insertParent(d, at(d, 'X').id, M.createNode('P'));
  assert.equal(shape(d), 'A\n\tB\n\tP\n\t\tX\n\tC\n');
  M.remove(d, [at(d, 'P').id, at(d, 'X').id]);
  assert.equal(shape(d), 'A\n\tB\n\tC\n');
});
test('the last root cannot be removed', () => {
  const d = tree('A\n\tB');
  assert.deepEqual(M.remove(d, [d.roots[0].id]), []);
  assert.equal(d.roots.length, 1);
});
test('move refuses cycles and keeps order', () => {
  const d = tree('A\n\tB\n\t\tC\n\tD\n\tE');
  assert.equal(M.move(d, [at(d, 'B').id], at(d, 'C').id), false);
  assert.equal(M.move(d, [at(d, 'B').id], at(d, 'B').id), false);
  assert.ok(M.move(d, [at(d, 'D').id, at(d, 'E').id], d.roots[0].id, 0));
  assert.equal(shape(d), 'A\n\tD\n\tE\n\tB\n\t\tC\n');
  assert.ok(M.move(d, [at(d, 'D').id], d.roots[0].id, 2));
  assert.equal(shape(d), 'A\n\tE\n\tD\n\tB\n\t\tC\n');
});
test('detach creates a root, moving it back clears its position', () => {
  const d = tree('A\n\tB');
  const b = at(d, 'B');
  M.move(d, [b.id], null);
  assert.equal(d.roots.length, 2);
  b.pos = { x: 5, y: 5 };
  M.move(d, [b.id], d.roots[0].id);
  assert.equal(d.roots.length, 1);
  assert.equal(b.pos, null);
});
test('reorder stays on the same side in a balanced map', () => {
  const d = tree('A\n\tB\n\tC\n\tD\n\tE');
  const right = () => d.roots[0].children.filter((c) => c.side === 'right').map((c) => c.text);
  assert.deepEqual(right(), ['B', 'C']);
  M.reorder(d, at(d, 'B').id, 1);
  assert.deepEqual(right(), ['C', 'B']);
  assert.equal(M.reorder(d, at(d, 'B').id, 1), false);
});
test('removing a node drops its connectors and slides', () => {
  const d = tree('A\n\tB\n\tC');
  d.connectors.push({ id: 'x', from: at(d, 'B').id, to: at(d, 'C').id, label: '' });
  d.slides.push(at(d, 'B').id);
  M.remove(d, [at(d, 'B').id]);
  assert.equal(d.connectors.length + d.slides.length, 0);
});
test('progress and measures roll up', () => {
  const d = tree('A\n\tB\n\t\t[x] C\n\t\t[ ] D\n\tE');
  assert.equal(M.progressOf(at(d, 'B')), 50);
  assert.equal(M.progressOf(at(d, 'E')), null);
  at(d, 'C').measures.k = 0.1; at(d, 'D').measures.k = 0.2; at(d, 'A').measures.k = 1;
  assert.equal(M.measureOf(d.roots[0], 'k'), 1.3);
  assert.equal(M.measureOf(at(d, 'E'), 'k'), null);
});
test('markdown headings and lists become a tree', () => {
  const r = M.textToNodes('# T\n## S\n- a\n  - b\n1. c\n## U');
  assert.equal(M.nodesToText(r), 'T\n\tS\n\t\ta\n\t\t\tb\n\t\tc\n\tU\n');
});
test('undo and redo restore exactly', () => {
  const h = new History(), snap = (d) => ({ doc: JSON.stringify(d), sel: [] });
  let d = tree('A\n\tB');
  const before = JSON.stringify(d);
  h.push(snap(d));
  M.remove(d, [at(d, 'B').id]);
  const after = JSON.stringify(d);
  d = JSON.parse(h.undo(snap(d)).doc);
  assert.equal(JSON.stringify(d), before);
  d = JSON.parse(h.redo(snap(d)).doc);
  assert.equal(JSON.stringify(d), after);
  assert.equal(h.redo(snap(d)), null);
});
test('a normalized document survives a round trip', () => {
  const d = welcomeMap();
  assert.deepEqual(M.normalizeDoc(JSON.parse(JSON.stringify(d))), JSON.parse(JSON.stringify(d)));
});
test('hostile or broken files are cleaned or rejected', () => {
  assert.throws(() => M.normalizeDoc(null));
  assert.throws(() => M.normalizeDoc({ hello: 1 }));
  assert.throws(() => M.normalizeDoc({ schema: 99, roots: [] }));
  const d = M.normalizeDoc({
    roots: [{ id: 'a', text: 5, link: 'javascript:alert(1)', style: { fill: 'url(x)', evil: 1, fontSize: 9999 }, image: { asset: 'nope' }, pos: { x: NaN, y: 1 }, children: [{ id: 'a' }, null] }],
    connectors: [{ from: 'a', to: 'zzz' }], theme: { background: 'red;}', palette: ['x'], font: 'evil' }, layout: 'constructor', assets: { '../x': {} },
  });
  const r = d.roots[0];
  assert.equal(r.text, ''); assert.equal(r.link, ''); assert.deepEqual(r.style, { fontSize: 72 }); assert.equal(r.image, null); assert.equal(r.pos, null);
  assert.notEqual(r.children[0].id, 'a');
  assert.equal(d.connectors.length, 0); assert.equal(d.layout, 'balanced'); assert.equal(d.theme.font, 'sans');
  assert.deepEqual(d.assets, {});
});
test('links', () => {
  assert.equal(M.safeLink('example.com/a'), 'https://example.com/a');
  assert.equal(M.safeLink('me@example.com'), 'mailto:me@example.com');
  assert.equal(M.safeLink('localhost:3000/x'), 'https://localhost:3000/x');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', ' JaVaScRiPt:x', 'file:///c:/x']) assert.equal(M.safeLink(bad), '');
});
test('templates carry styling, and nodes only when asked', () => {
  const d = tree('A\n\tB', { theme: THEMES[3], layout: 'org' });
  d.assets.img = { name: 'a', mime: 'image/png', size: 1 };
  d.roots[0].image = { asset: 'img', w: 10, h: 10, place: 'above' };
  const bare = M.makeTemplate(d, 'T', false), full = M.makeTemplate(d, 'T', true);
  assert.equal(bare.doc.roots, null); assert.equal(bare.assetMap.size, 0); assert.deepEqual(bare.doc.assets, {});
  assert.equal(full.doc.roots[0].image.asset, full.assetMap.get('img'));
  const restored = M.normalizeDoc(JSON.parse(JSON.stringify(bare.doc)));
  const target = tree('X');
  target.roots[0].style = { fill: '#ff0000' };
  M.applyStyling(target, restored);
  assert.deepEqual(target.theme, { ...cleanTheme(THEMES[3]), name: 'T' });
  assert.equal(target.layout, 'org'); assert.equal(target.roots[0].text, 'X'); assert.equal(target.roots[0].style.fill, '#ff0000');
  M.applyStyling(target, restored, false);
  assert.deepEqual(target.roots[0].style, {});
});
test('rules match', () => {
  const n = M.createNode('Hello World', { progress: 100, tags: ['Urgent'], icons: ['⭐'] });
  const ok = (field, value) => matches({ field, value }, n, 2);
  assert.ok(ok('status', 'done') && ok('tag', 'urgent') && ok('text', 'world') && ok('level', '2') && ok('sticker', '⭐'));
  assert.ok(!ok('status', 'todo') && !ok('text', '') && !ok('tag', 'urg'));
});
test('every theme meets AA contrast at every level and branch colour', () => {
  for (const t of THEMES) {
    const d = M.createMap({ theme: t, roots: [M.createNode('r', { children: t.palette.map(() => M.createNode('1', { children: [M.createNode('2', { children: [M.createNode('3')] })] })) })] });
    for (const { style, depth } of resolveStyles(d).values()) {
      const backs = style.fill === 'none' ? [t.background, t.background2].filter(Boolean) : [style.fill];
      for (const b of backs) assert.ok(contrast(style.text, b) >= 4.5, `${t.name} level ${depth}: ${style.text} on ${b} = ${contrast(style.text, b).toFixed(2)}`);
    }
  }
});
test('no layout overlaps nodes', () => {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const grow = (depth) => M.createNode('word '.repeat(1 + Math.floor(rnd() * 9)), {
    children: depth > 3 ? [] : Array.from({ length: Math.floor(rnd() * 4) + (depth === 0 ? 4 : 0) }, () => grow(depth + 1)),
    group: rnd() < 0.1 ? { title: 'Group' } : null, summary: rnd() < 0.1 ? 'Sum' : null,
  });
  for (let round = 0; round < 8; round++) {
    const roots = [grow(0), grow(0), grow(2)];
    roots[2].pos = { x: 40, y: 10 };
    for (const layout of Object.keys(M.LAYOUTS)) {
      const d = M.createMap({ layout, roots: structuredClone(roots) }), st = resolveStyles(d);
      const sc = buildScene(d, st, estimateSize(st)), r = [...sc.nodes.values()];
      assert.equal(r.length, M.countNodes(d));
      for (const e of sc.edges) assert.ok(!/NaN|undefined|Infinity/.test(e.d));
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const a = r[i], b = r[j];
        assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01, `${layout} round ${round} overlap`);
      }
    }
  }
});
test('collapsed branches are hidden and focus shows one branch', () => {
  const d = tree('A\n\tB\n\t\tC\n\tD'), run = (o) => { const st = resolveStyles(d); return [...buildScene(d, st, estimateSize(st), o).nodes.keys()]; };
  at(d, 'B').collapsed = true;
  assert.equal(run().length, 3);
  at(d, 'B').collapsed = false;
  assert.deepEqual(run({ focus: at(d, 'B') }), [at(d, 'B').id, at(d, 'C').id]);
});
test('starters and thumbnails build', () => {
  for (const s of STARTERS) assert.ok(thumbnail(s.build('T')).shapes.length > 0);
  for (const t of THEMES) assert.ok(!JSON.stringify(thumbnail(previewDoc(t))).includes('NaN'));
});

test('levels can be styled down to level 7', async () => {
  const { THEMES, LEVEL_NAMES, cleanTheme, resolveStyles } = await import('../js/core/themes.js');
  assert.equal(LEVEL_NAMES.length, 8);
  for (const t of THEMES) assert.equal(t.levels.length, 8);
  // An older map saved four levels: deeper ones carry on from the last.
  const old = cleanTheme({ ...THEMES[0], id: 'custom', levels: THEMES[0].levels.slice(0, 4).map((l, i) => ({ ...l, fontSize: 20 + i })) });
  assert.deepEqual(old.levels.map((l) => l.fontSize), [20, 21, 22, 23, 23, 23, 23, 23]);
  // Level 5 has its own style; level 9 uses level 7's.
  const theme = structuredClone(THEMES[0]);
  theme.levels[5].fontSize = 30; theme.levels[7].fontSize = 40;
  let chain = { id: 'n9', text: 'x', children: [], style: {} };
  for (let i = 8; i >= 0; i--) chain = { id: `n${i}`, text: 'x', children: [chain], style: {} };
  const s = resolveStyles({ theme, roots: [chain], rules: [] });
  assert.equal(s.get('n5').style.fontSize, 30);
  assert.equal(s.get('n9').style.fontSize, 40);
});

test('a theme saved with four levels still styles deep nodes', () => {
  const theme = { ...structuredClone(THEMES[0]), levels: THEMES[0].levels.slice(0, 4) };
  let chain = { id: 'n6', text: 'x', children: [], style: {} };
  for (let i = 5; i >= 0; i--) chain = { id: `n${i}`, text: 'x', children: [chain], style: {} };
  const s = resolveStyles({ theme, roots: [chain], rules: [] });
  assert.equal(s.get('n6').style.fontSize, theme.levels[3].fontSize);
  assert.equal(cleanTheme(theme).levels.length, 8);
});

test('an older map on a built-in theme gets the deeper levels of that theme', () => {
  const t = THEMES.find((x) => x.id === 'sunset'), old = cleanTheme({ ...t, levels: t.levels.slice(0, 4) });
  assert.deepEqual(old.levels, t.levels);
});

test('each deeper level is smaller, lighter and softer, and stays readable', async () => {
  const { contrast: c } = await import('../js/core/color.js');
  for (const t of THEMES) {
    const bgs = [t.background, t.background2].filter(Boolean), worst = (x) => Math.min(...bgs.map((b) => c(x, b)));
    for (let i = 4; i < t.levels.length; i++) {
      const a = t.levels[i - 1], b = t.levels[i];
      assert.ok(b.fontSize < a.fontSize && b.weight < a.weight, `${t.id} level ${i} size and weight`);
      assert.ok(worst(b.text) < worst(a.text) && worst(b.text) >= 4.5, `${t.id} level ${i} color`);
      assert.notEqual(b.shape, 'underline');
    }
  }
});

test('levels from earlier built-in theme versions are upgraded, hand-styled ones are kept', () => {
  const nordic = THEMES.find((t) => t.id === 'nordic'), paper = THEMES.find((t) => t.id === 'paper');
  const old = { ...structuredClone(nordic), levels: [...nordic.levels.slice(0, 4).map((l) => ({ ...l })),
    { shape: 'underline', fill: 'none', text: '#3d4350', border: 'branch', borderWidth: 1, fontSize: 12.5, weight: 400, italic: false, shadow: false, align: 'left' },
    { shape: 'plain', fill: 'none', text: 'branch', border: 'none', borderWidth: 0, fontSize: 12.5, weight: 500, italic: false, shadow: false, align: 'left' },
    { shape: 'round', fill: 'soft', text: '#2b303a', border: 'none', borderWidth: 0, fontSize: 12, weight: 400, italic: false, shadow: false, align: 'left' },
    { shape: 'plain', fill: 'none', text: '#5f6673', border: 'none', borderWidth: 0, fontSize: 11.5, weight: 400, italic: true, shadow: false, align: 'left' }] };
  assert.deepEqual(cleanTheme(old).levels, nordic.levels);
  const underlined = { ...structuredClone(paper), levels: paper.levels.slice(0, 4).map((l) => ({ ...l })) };
  Object.assign(underlined.levels[1], { shape: 'underline', border: 'branch', borderWidth: 2 });
  assert.equal(cleanTheme(underlined).levels[1].shape, 'plain');
  const mine = structuredClone(old);
  mine.levels[4].fontSize = 20; // changed by hand: left alone
  assert.equal(cleanTheme(mine).levels[4].shape, 'underline');
});
