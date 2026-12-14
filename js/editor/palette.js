// Searchable pickers: the command palette and "choose a topic".
import { h, isMac } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { COMMANDS } from './commands.js';
import { pretty } from './shortcuts.js';
import { walk } from '../core/model.js';

/** Letters of q in order inside s; lower is better, null when absent. */
export function fuzzy(q, s) {
  q = q.toLowerCase(); s = s.toLowerCase();
  const at = s.indexOf(q);
  if (at >= 0) return at;
  let i = -1, cost = 50;
  for (const ch of q.replace(/\s/g, '')) {
    const j = s.indexOf(ch, i + 1);
    if (j < 0) return null;
    cost += j - i;
    i = j;
  }
  return cost;
}
/** items: { label, hint, icon, keys, value }. Resolves to the chosen value or null. */
export function picker(title, items, placeholder = 'Type to search') {
  return new Promise((resolve) => {
    const before = document.activeElement;
    let shown = [], active = 0, result = null;
    const list = h('div', { class: 'picker-list', role: 'listbox', id: 'picker-list', 'aria-label': title });
    const input = h('input', { type: 'text', placeholder, autofocus: true, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'picker-list', 'aria-label': title, spellcheck: 'false' });
    const d = h('dialog', { class: 'picker', 'aria-label': title }, h('div', { class: 'picker-input' }, icon('search'), input), list);
    const choose = (i) => { if (shown[i]) { result = shown[i].value; d.close(); } };
    const mark = () => {
      [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
      list.children[active]?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `pick-${active}`);
    };
    const draw = () => {
      const q = input.value.trim();
      shown = (q ? items.map((i) => [fuzzy(q, `${i.label} ${i.hint || ''}`), i]).filter(([s]) => s != null).sort((a, b) => a[0] - b[0]).map(([, i]) => i) : items).slice(0, 80);
      active = 0;
      list.replaceChildren(...(shown.length ? shown.map((i, n) => h('div', { class: 'pick', role: 'option', id: `pick-${n}`, onclick: () => choose(n), onpointermove: () => { if (active !== n) { active = n; mark(); } } },
        i.icon && icon(i.icon), h('span', { class: 'grow' }, i.label), i.hint && h('small', null, i.hint), i.keys && h('kbd', null, i.keys))) : [h('p', { class: 'empty' }, 'Nothing matches. Try another word.')]));
      mark();
    };
    input.addEventListener('input', draw);
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); active = (active + step + shown.length) % (shown.length || 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    });
    d.addEventListener('pointerdown', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); if (before?.isConnected) before.focus({ preventScroll: true }); resolve(result); });
    document.body.append(d);
    d.showModal();
    draw();
  });
}
export async function commandPalette(ctx, keys) {
  const cmd = await picker('Command palette', COMMANDS.filter((c) => !c.hidden && c.id !== 'palette').map((c) => ({ label: c.title, hint: c.group, icon: c.icon, keys: pretty(keys.first(c.id), isMac), value: c })), 'What do you want to do?');
  cmd?.run(ctx);
}
/** Choose a topic from a list. skip: Set of ids to leave out. */
export function pickNode(doc, title, skip = new Set()) {
  const items = [];
  walk(doc.roots, (n, parent) => { if (skip.has(n.id)) return false; items.push({ label: n.text.replace(/\n/g, ' ') || 'Untitled topic', hint: parent?.text.slice(0, 40), icon: 'child', value: n.id }); });
  return picker(title, items, 'Find a topic');
}
