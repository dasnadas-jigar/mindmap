import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, PRESETS, byId } from '../js/editor/commands.js';
import { resolveKeys, comboOf, pretty, Shortcuts, RESERVED } from '../js/editor/shortcuts.js';

const ev = (key, o = {}) => ({ key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
const store = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test('no preset binds one key to two commands', () => {
  for (const preset of Object.keys(PRESETS)) {
    const seen = {};
    for (const [id, keys] of Object.entries(resolveKeys({ preset }))) for (const k of keys) {
      assert.ok(!seen[k], `${preset}: ${k} is both ${seen[k]} and ${id}`);
      assert.ok(!RESERVED.includes(k));
      seen[k] = id;
    }
    for (const id of Object.keys(PRESETS[preset].keys)) assert.ok(byId[id], id);
  }
  assert.equal(new Set(COMMANDS.map((c) => c.id)).size, COMMANDS.length);
});
test('key presses are named consistently', () => {
  assert.equal(comboOf(ev('z', { ctrlKey: true })), 'Mod+Z');
  assert.equal(comboOf(ev('Z', { metaKey: true, shiftKey: true })), 'Mod+Shift+Z');
  assert.equal(comboOf(ev('?', { shiftKey: true })), '?');
  assert.equal(comboOf(ev('{', { shiftKey: true })), '{');
  assert.equal(comboOf(ev('{', { ctrlKey: true, altKey: true })), '{');
  assert.equal(comboOf(ev(' ', { shiftKey: true, code: 'Space' })), 'Shift+Space');
  assert.equal(comboOf(ev('ç', { altKey: true, code: 'KeyC' })), 'Alt+C');
  assert.equal(comboOf(ev('ન', { code: 'KeyN' })), 'N');
  assert.equal(comboOf(ev('v', { ctrlKey: true, altKey: true, code: 'KeyV' })), 'Mod+Alt+V');
  assert.equal(comboOf(ev('+', { ctrlKey: true, shiftKey: true })), 'Mod++');
  assert.equal(comboOf(ev('Shift')), null);
  assert.equal(pretty('Mod+Shift+Z'), 'Ctrl+Shift+Z');
  assert.equal(pretty('Mod++'), 'Ctrl++');
});
test('rebinding, letters off, and vertical layouts', () => {
  const s = store(), k = new Shortcuts(s);
  assert.equal(k.bind('find', 'Tab').id, 'child');
  assert.equal(new Shortcuts(s).find(ev('Tab')).cmd.id, 'find');
  k.update({ custom: {}, letters: false });
  assert.equal(k.find(ev('i')), undefined);
  assert.equal(k.find(ev('Tab')).cmd.id, 'child');
  assert.equal(k.find(ev('Tab'), true).cmd.id, 'sibling');
  assert.equal(k.find(ev('Enter'), true).cmd.id, 'child');
});
