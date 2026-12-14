// Outline view: the same map as an editable indented list.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { walk, move, insert, createNode } from '../core/model.js';

export class Outline {
  constructor(host, ed) {
    Object.assign(this, { host, ed });
    ed.on('change', () => this.draw()).on('select', () => this.mark()).on('open', () => this.draw());
  }
  get open() { return !this.host.hidden; }
  toggle(on = !this.open) {
    this.host.hidden = !on;
    if (on) { this.draw(); this.focus(this.ed.primary); }
  }
  draw() {
    if (!this.open || !this.ed.doc || this.busy) return;
    const active = document.activeElement?.dataset?.row, at = document.activeElement?.selectionStart, rows = [];
    walk(this.ed.doc.roots, (n, p, depth) => {
      const kids = n.children.length > 0;
      rows.push(h('div', { class: `o-row ${depth === 0 ? 'o-root' : ''}`, style: { paddingLeft: `${8 + depth * 18}px` }, dataset: { id: n.id } },
        h('button', { type: 'button', class: `o-fold ${n.collapsed ? 'closed' : ''}`, disabled: !kids, 'aria-label': n.collapsed ? 'Expand' : 'Collapse', tabindex: '-1', onclick: () => this.ed.fold([n.id]) }, kids ? icon('chevron', 14) : h('i')),
        h('textarea', { rows: 1, value: n.text, dataset: { row: n.id }, 'aria-label': `Level ${depth + 1} topic`, onfocus: () => { if (this.ed.primary !== n.id) { this.busy = true; this.ed.goTo(n.id); this.busy = false; this.mark(); this.focus(n.id); } }, oninput: (e) => this.type(n.id, e.target.value), onkeydown: (e) => this.key(e, n.id) })));
      return !n.collapsed;
    });
    this.host.querySelector('.o-list').replaceChildren(...rows);
    this.mark();
    if (active) this.focus(active, at);
  }
  mark() {
    if (this.open) for (const r of this.host.querySelectorAll('.o-row')) r.classList.toggle('current', r.dataset.id === this.ed.primary);
  }
  focus(id, at) {
    const t = this.host.querySelector(`[data-row="${CSS.escape(id || '')}"]`);
    if (!t) return;
    if (document.activeElement !== t) t.focus();
    if (at != null) t.setSelectionRange(at, at);
  }
  type(id, text) {
    this.busy = true;
    this.ed.change('Edit text', () => { this.ed.node(id).text = text; }, { merge: `outline${id}`, animate: false });
    this.busy = false;
  }
  key(e, id) {
    e.stopPropagation();
    if (e.isComposing) return;
    const { ed } = this, x = ed.index.get(id), t = e.target;
    const run = (label, fn, then = id) => { e.preventDefault(); ed.change(label, fn); this.draw(); this.focus(typeof then === 'function' ? then() : then); };
    const step = (d) => { const r = [...this.host.querySelectorAll('textarea')], n = r[r.indexOf(t) + d]; if (n) { e.preventDefault(); n.focus(); } };
    if (e.key === 'Enter' && !e.shiftKey) {
      const n = createNode('');
      run('Add topic', (d) => { if (x.parent && !(x.node.children.length && !x.node.collapsed)) { n.side = x.node.side; insert(d, n, x.parent.id, x.index + 1); } else insert(d, n, id, 0); }, n.id);
    } else if (e.key === 'Tab' && !e.shiftKey) {
      const prev = x.list[x.index - 1];
      e.preventDefault();
      if (prev && x.parent) run('Indent', (d) => { prev.collapsed = false; return move(d, [id], prev.id); });
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const p = x.parent && ed.index.get(x.parent.id);
      if (p?.parent) run('Outdent', (d) => move(d, [id], p.parent.id, p.index + 1));
    } else if (e.key === 'Backspace' && !t.value && x.parent && !x.node.children.length) {
      const rows = [...this.host.querySelectorAll('textarea')], before = rows[rows.indexOf(t) - 1]?.dataset.row;
      run('Delete', (d) => { ed.index.get(id).list.splice(x.index, 1); ed.sel = new Set([before || d.roots[0].id]); ed.primary = before || d.roots[0].id; }, before);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { ed.select([id]); run('Reorder', () => { const l = x.list, j = x.index + (e.key === 'ArrowUp' ? -1 : 1); if (!l[j]) return false; [l[x.index], l[j]] = [l[j], l[x.index]]; }); }
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'Escape') ed.viewport.focus();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); ed[e.shiftKey ? 'redo' : 'undo'](); this.draw(); }
  }
}
