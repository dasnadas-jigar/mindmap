// Presentation: zooms from branch to branch, full screen.
import { h } from '../ui/dom.js';
import { iconButton } from '../ui/ui.js';
import { walk, indexDoc } from '../core/model.js';

/** Slides chosen in the storyboard, or the overview followed by each main branch. */
export function slidesOf(doc) {
  const idx = indexDoc(doc), chosen = doc.slides.filter((id) => idx.has(id));
  return [null, ...(chosen.length ? chosen : doc.roots.flatMap((r) => r.children.map((c) => c.id))), null];
}

export function present(ed, onEnd) {
  const slides = slidesOf(ed.doc), saved = { view: { ...ed.r.view }, sel: [...ed.sel], folded: new Map() };
  let at = 0;
  // Open every branch for the show. This touches the live document but is put back and never saved.
  walk(ed.doc.roots, (n) => { saved.folded.set(n.id, n.collapsed); n.collapsed = false; });
  ed.commitEdit();
  ed.focus = null;
  ed.locked = true;
  document.body.classList.add('presenting');
  const count = h('span', { class: 'p-count', 'aria-live': 'polite' });
  const bar = h('div', { class: 'p-bar' }, iconButton('back', 'Previous', () => go(-1)), count, iconButton('back', 'Next', () => go(1), { class: 'icon-btn flip' }), iconButton('close', 'End presentation (Esc)', () => end()));
  document.body.append(bar);

  const show = () => {
    const id = slides[at], ids = id && new Set();
    if (id) walk([ed.node(id)], (n) => { ids.add(n.id); });
    ed.filter = ids;
    ed.sel = new Set();
    ed.primary = null;
    ed.render({ animate: false });
    let b;
    if (ids) {
      b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const k of ids) { const r = ed.r.scene.nodes.get(k); b = { x0: Math.min(b.x0, r.x), y0: Math.min(b.y0, r.y), x1: Math.max(b.x1, r.x + r.w), y1: Math.max(b.y1, r.y + r.h) }; }
    }
    ed.r.fit(b, { max: 2.2, pad: 90 });
    count.textContent = `${at + 1} / ${slides.length}`;
  };
  const go = (d) => { const n = at + d; if (n >= 0 && n < slides.length) { at = n; show(); } };
  const key = (e) => {
    e.stopPropagation();
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) go(1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(-1);
    else if (e.key === 'Home') go(-at);
    else if (e.key === 'End') go(slides.length - 1 - at);
    else if (e.key === 'Escape') end();
    else return;
    e.preventDefault();
  };
  const full = () => { if (!document.fullscreenElement) end(); else show(); };
  const resize = () => show();
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    removeEventListener('keydown', key, true);
    removeEventListener('resize', resize);
    document.removeEventListener('fullscreenchange', full);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    bar.remove();
    document.body.classList.remove('presenting');
    ed.locked = false;
    ed.filter = null;
    if (ed.doc) {
      walk(ed.doc.roots, (n) => { n.collapsed = saved.folded.get(n.id) ?? n.collapsed; });
      ed.sel = new Set(saved.sel);
      ed.primary = saved.sel.at(-1) || null;
      ed.render({ animate: false });
      ed.r.view = saved.view;
      ed.r.applyView();
      ed.viewport.focus();
      ed.emit('select');
    }
    onEnd();
  };
  addEventListener('keydown', key, true);
  addEventListener('resize', resize);
  document.addEventListener('fullscreenchange', full);
  document.documentElement.requestFullscreen?.().catch(() => {});
  show();
  return end;
}
