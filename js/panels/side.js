// Smaller side panels: measurements, storyboard and version history.
import { h, ago } from '../ui/dom.js';
import { button, iconButton, thumb, dialog, oops } from '../ui/ui.js';
import { walk, measureOf, normalizeDoc, uid, countNodes } from '../core/model.js';

export function measuresPanel({ ed, view }) {
  const { doc } = ed, rows = [];
  walk(doc.roots, (n, p, depth) => { rows.push([n, depth]); });
  return {
    title: 'Measurements', body: [
      h('p', { class: 'muted' }, 'Add a column such as Cost or Hours. Totals add up through each branch.'),
      doc.measures.map((m, i) => h('div', { class: 'row' }, h('input', { type: 'text', value: m.name, maxlength: 80, 'aria-label': 'Column name', onchange: (e) => ed.change('Rename column', (d) => { d.measures[i].name = e.target.value.trim() || m.name; }) }),
        iconButton('trash', `Delete ${m.name}`, () => ed.change('Delete column', (d) => { d.measures.splice(i, 1); walk(d.roots, (n) => { delete n.measures[m.id]; }); })))),
      button('Add column', () => { ed.change('Add column', (d) => { d.measures.push({ id: uid(), name: ['Cost', 'Hours', 'Score'][d.measures.length] || `Value ${d.measures.length + 1}` }); }); }, { icon: 'plus', kind: doc.measures.length ? '' : 'primary' }),
      doc.measures.length > 0 && h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Topic'), doc.measures.map((m) => h('th', null, m.name)))),
        h('tbody', null, rows.map(([n, depth]) => h('tr', { class: n.id === ed.primary ? 'current' : '' },
          h('td', { style: { paddingLeft: `${8 + depth * 12}px` } }, h('button', { type: 'button', class: 'link', onclick: () => ed.goTo(n.id) }, n.text.slice(0, 40) || 'Untitled')),
          doc.measures.map((m) => h('td', null, h('input', { type: 'number', step: 'any', value: n.measures[m.id] ?? '', 'aria-label': `${m.name} for ${n.text}`, placeholder: n.children.length ? String(measureOf(n, m.id) ?? '') : '', title: n.children.length ? `Total: ${measureOf(n, m.id) ?? 0}` : null,
            onchange: (e) => { const x = ed.node(n.id); if (x) ed.change('Measurement', () => { if (e.target.value === '') delete x.measures[m.id]; else x.measures[m.id] = Number(e.target.value); }); } })))))),
        h('tfoot', null, h('tr', null, h('th', null, 'Total'), doc.measures.map((m) => h('th', null, doc.roots.reduce((s, r) => s + (measureOf(r, m.id) || 0), 0).toLocaleString())))))),
      button('Back to details', () => view.panel('details'), { icon: 'back' }),
    ],
  };
}

export function storyboardPanel({ ed, view }) {
  const { doc } = ed, { slides } = doc, sel = ed.node();
  const swap = (i, j) => ed.change('Reorder slides', (d) => { [d.slides[i], d.slides[j]] = [d.slides[j], d.slides[i]]; });
  return {
    title: 'Storyboard', body: [
      h('p', { class: 'muted' }, slides.length ? 'Each slide zooms to one branch.' : 'Without slides, Present walks through the whole map and then each main branch. Add topics here to choose your own order.'),
      h('ol', { class: 'slides' }, slides.map((id, i) => h('li', null, h('button', { type: 'button', class: 'link grow', onclick: () => ed.goTo(id) }, ed.node(id)?.text.slice(0, 60) || 'Untitled'),
        iconButton('up', 'Move up', () => swap(i, i - 1), { disabled: i === 0 }), iconButton('down', 'Move down', () => swap(i, i + 1), { disabled: i === slides.length - 1 }),
        iconButton('close', 'Remove slide', () => ed.change('Remove slide', (d) => { d.slides.splice(i, 1); }))))),
      h('div', { class: 'row' }, button('Add selected', () => ed.change('Add slide', (d) => { d.slides.push(...ed.sel); }), { icon: 'plus', disabled: !sel }), button('Present', () => view.present(), { icon: 'present', kind: 'primary' })),
    ],
  };
}

export function historyPanel({ ed, view, app }) {
  const list = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading versions…'));
  const open = async (fileId, rev) => {
    try {
      const old = { ...normalizeDoc(await app.drive.revision(fileId, rev.id)), id: ed.doc.id };
      const ok = await dialog({ title: `Version from ${new Date(rev.modifiedTime).toLocaleString()}`, wide: true, body: h('div', { class: 'stack' }, h('div', { class: 'big-thumb' }, thumb(old)), h('p', { class: 'muted' }, `${old.title}, ${countNodes(old)} topics. Restoring replaces the current map. You can undo it.`)), actions: [{ label: 'Cancel', value: null }, { label: 'Restore this version', value: true, kind: 'primary' }] });
      if (ok) {
        ed.change('Restore version', (d) => { const { assets } = d; Object.assign(d, old, { createdAt: d.createdAt, assets: { ...assets, ...old.assets } }); });
        ed.r.fit();
        view.say('Version restored.');
      }
    } catch (e) { oops(e); }
  };
  (async () => {
    if (!app.sync) return list.replaceChildren(h('p', { class: 'muted' }, 'Version history comes from Google Drive. Sign in to start keeping versions. Until then, Undo covers this session.'));
    const rec = await app.repo.get(app.owner, ed.doc.id);
    if (!rec?.fileId) return list.replaceChildren(h('p', { class: 'muted' }, 'This map has not reached Google Drive yet. Versions appear after the first upload.'));
    const revs = await app.drive.revisions(rec.fileId);
    list.replaceChildren(h('p', { class: 'muted' }, 'Google Drive usually keeps about 30 days or 100 versions.'), ...revs.map((r, i) => h('button', { type: 'button', class: 'version', onclick: () => open(rec.fileId, r) }, h('span', null, new Date(r.modifiedTime).toLocaleString()), h('small', null, i === 0 ? 'Latest saved' : ago(r.modifiedTime)))));
  })().catch((e) => list.replaceChildren(h('p', { class: 'muted' }, e.message)));
  return { title: 'Version history', body: [list], still: true };
}
