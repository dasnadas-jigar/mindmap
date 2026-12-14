// Details of the selected topic: note, link, stickers, tags, progress, image, files, numbers, group, summary, connectors.
import { h, fileSize } from '../ui/dom.js';
import { icon, STICKERS } from '../ui/icons.js';
import { button, iconButton, field, select, slider, color, toggle, oops } from '../ui/ui.js';
import { markdown } from '../ui/markdown.js';
import { safeLink, progressOf, measureOf, walk, IMAGE_PLACES } from '../core/model.js';
import { isImage } from '../storage/assets.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function detailsPanel(ctx, section) {
  const { ed, view, app } = ctx, n = ed.node();
  if (!n) return { title: 'Details', body: [h('p', { class: 'muted' }, 'Select a topic to see its details.')] };
  const { doc } = ed, id = n.id;
  // Text boxes save when left, possibly after another topic was selected, so they hold on to their own topic.
  const put = (label, fn, merge) => { if (ed.node(id)) ed.change(label, () => { fn(ed.node(id)); }, { merge, animate: false }); };
  const each = (label, fn) => ed.patch(label, fn);
  const sec = (key, title, ...kids) => h('section', { dataset: { section: key } }, h('h3', null, title), kids);

  const preview = h('div', { class: 'markdown' }), note = h('textarea', { rows: 6, value: n.note, placeholder: 'Write a longer note. **Bold**, lists and links work.', 'aria-label': 'Note', dataset: { focus: 'note' } });
  const show = () => { preview.replaceChildren(...markdown(note.value)); preview.hidden = !note.value.trim(); };
  note.addEventListener('input', () => { show(); put('Note', (x) => { x.note = note.value; }, `note${id}`); });
  show();

  const link = h('input', { type: 'text', value: n.link.startsWith('map:') ? '' : n.link, placeholder: n.link.startsWith('map:') ? 'Linked to one of your maps' : 'https:// or email address', 'aria-label': 'Link', dataset: { focus: 'link' } });
  link.addEventListener('keydown', (e) => { if (e.key === 'Enter') link.blur(); });
  link.addEventListener('change', () => {
    const v = safeLink(link.value);
    if (link.value.trim() && !v) return view.say('That link is not supported. Use a web or email address.');
    put('Link', (x) => { x.link = v; });
  });
  const maps = h('select', { 'aria-label': 'Link to one of your maps', onchange: (e) => put('Link', (x) => { x.link = e.target.value ? `map:${e.target.value}` : ''; }) }, h('option', { value: '' }, 'None'));
  app.repo.list(app.owner, 'map').then((l) => maps.append(...l.filter((r) => r.id !== doc.id).map((r) => h('option', { value: r.id, selected: n.link === `map:${r.id}` }, r.title))), oops);

  const known = new Set();
  walk(doc.roots, (x) => { x.tags.forEach((t) => known.add(t)); });
  const tag = h('input', { type: 'text', placeholder: 'Add a tag, press Enter', list: 'known-tags', maxlength: 60, 'aria-label': 'Add tag', dataset: { focus: 'tags' } });
  tag.addEventListener('keydown', (e) => {
    const v = tag.value.trim().replace(/,$/, '');
    if ((e.key === 'Enter' || e.key === ',') && v) { e.preventDefault(); tag.value = ''; each('Add tag', (x) => { if (!x.tags.includes(v)) x.tags.push(v); }); view.refresh(true, 'tags'); }
  });

  const rolled = n.children.some((c) => progressOf(c) != null), p = progressOf(n);
  const im = n.image, links = doc.connectors.filter((c) => c.from === id || c.to === id);

  return {
    title: 'Details', section,
    body: [
      sec('note', 'Note', note, preview),
      sec('link', 'Link', link, field('Or a map', maps), n.link && button('Open', () => view.openLink(n.link), { icon: 'link' })),
      sec('stickers', 'Stickers', h('details', { open: section === 'stickers' || view.stickersOpen, ontoggle: (e) => { view.stickersOpen = e.target.open; } }, h('summary', null, n.icons.length ? n.icons.join(' ') : 'Choose stickers'), n.icons.length > 0 && button('Remove all', () => each('Stickers', (x) => { x.icons = []; }), { icon: 'close' }),
        Object.entries(STICKERS).map(([name, list]) => h('div', { class: 'stickers-grid', role: 'group', 'aria-label': name }, list.map((s, i) => h('button', { type: 'button', 'aria-pressed': String(n.icons.includes(s)), dataset: i === 0 && name === 'Status' ? { focus: 'stickers' } : {}, 'aria-label': s, onclick: () => { const on = n.icons.includes(s); each('Stickers', (x) => { x.icons = on ? x.icons.filter((y) => y !== s) : [...x.icons.filter((y) => y !== s), s]; }); } }, s)))))),
      sec('tags', 'Tags', h('div', { class: 'tags' }, n.tags.map((t) => h('span', { class: 'tag' }, t, iconButton('close', `Remove ${t}`, () => each('Remove tag', (x) => { x.tags = x.tags.filter((y) => y !== t); }))))), tag, h('datalist', { id: 'known-tags' }, [...known].map((t) => h('option', { value: t })))),
      sec('progress', 'Progress', rolled ? h('p', { class: 'muted' }, `${p}% complete, averaged from the topics below.`) : [
        h('div', { class: 'segments' }, [['None', null], ['To do', 0], ['Doing', 50], ['Done', 100]].map(([l, v]) => h('button', { type: 'button', 'aria-pressed': String(v === null ? n.progress == null : n.progress != null && (v === 50 ? n.progress > 0 && n.progress < 100 : n.progress === v)), onclick: () => each('Progress', (x) => { x.progress = v; }) }, l))),
        n.progress != null && slider(n.progress, 0, 100, 5, (v) => put('Progress', (x) => { x.progress = v; }, `prog${id}`), '%', 'Progress')]),
      sec('image', 'Image', im ? [
        field('Position', select(Object.fromEntries(IMAGE_PLACES.map((x) => [x, cap(x)])), im.place, (v) => put('Image position', (x) => { x.image = { ...x.image, place: v }; }))),
        field('Width', slider(im.w, 24, 1200, 4, (v) => put('Resize image', (x) => { x.image = { ...x.image, w: v, h: Math.max(16, Math.round((v * im.h) / im.w)) }; }, `imw${id}`), ' px', 'Image width')),
        h('div', { class: 'row' }, button('View', () => view.viewAsset(im.asset), { icon: 'search' }), button('Replace', () => view.replaceImage(), { icon: 'image' }), button('Remove', () => put('Remove image', (x) => { x.image = null; }), { icon: 'trash' })),
      ] : [button('Add image', () => view.addImage(), { icon: 'image' }), h('p', { class: 'muted' }, 'You can also paste or drop an image on a topic.')]),
      sec('files', 'Attachments', n.attachments.map((a, i) => { const m = doc.assets[a.asset]; return h('div', { class: 'file' }, icon('clip'), h('button', { type: 'button', class: 'link grow', onclick: () => (isImage({ type: m.mime }) ? view.viewAsset(a.asset) : view.downloadAsset(a.asset)) }, m.name), h('small', null, fileSize(m.size)),
        iconButton('export', `Download ${m.name}`, () => view.downloadAsset(a.asset)), iconButton('trash', `Remove ${m.name}`, () => put('Remove file', (x) => { x.attachments.splice(i, 1); }))); }), button('Attach file', () => view.attachFile(), { icon: 'clip' })),
      sec('numbers', 'Measurements', doc.measures.length ? doc.measures.map((m) => field(m.name, h('input', { type: 'number', step: 'any', value: n.measures[m.id] ?? '', onchange: (e) => put('Measurement', (x) => { if (e.target.value === '') delete x.measures[m.id]; else x.measures[m.id] = Number(e.target.value); }) }), n.children.length ? `Total with branch: ${measureOf(n, m.id) ?? 0}` : null)) : h('p', { class: 'muted' }, 'Track cost, hours or anything numeric.'),
        button('Set up columns', () => view.panel('measures'), { icon: 'measure' })),
      sec('group', 'Group and summary',
        toggle('Outline this branch', !!n.group, (v) => put('Group', (x) => { x.group = v ? { title: '' } : null; })),
        n.group && field('Group title', h('input', { type: 'text', maxlength: 200, value: n.group.title, oninput: (e) => put('Group title', (x) => { if (x.group) x.group.title = e.target.value; }, `grp${id}`) })),
        toggle('Summary bracket', n.summary != null, (v) => put('Summary', (x) => { x.summary = v ? 'Summary' : null; })),
        n.summary != null && field('Summary text', h('input', { type: 'text', maxlength: 500, value: n.summary, dataset: { focus: 'summary' }, oninput: (e) => put('Summary', (x) => { x.summary = e.target.value; }, `sum${id}`) }))),
      sec('connectors', 'Connections', links.map((c) => {
        const other = ed.node(c.from === id ? c.to : c.from), edit = (fn, merge) => ed.change('Connection', (d) => { const x = d.connectors.find((y) => y.id === c.id); if (!x) return false; fn(x); }, { merge, animate: false });
        return h('details', { open: section === c.id }, h('summary', null, `${c.from === id ? 'To' : 'From'} ${other?.text.slice(0, 40) || 'topic'}`),
          field('Label', h('input', { type: 'text', maxlength: 300, value: c.label, dataset: { focus: c.id }, oninput: (e) => edit((x) => { x.label = e.target.value; }, `cl${c.id}`) })),
          field('Color', color(c.color || 'theme', (v) => edit((x) => { x.color = v === 'theme' ? null : v; }, `cc${c.id}`), { theme: 'From theme' }, 'Connection color')), toggle('Dashed', c.dash, (v) => edit((x) => { x.dash = v; })),
          h('div', { class: 'row' }, button('Reverse', () => edit((x) => { [x.from, x.to] = [x.to, x.from]; }), { icon: 'redo' }), button('Delete', () => ed.change('Delete connection', (d) => { d.connectors = d.connectors.filter((x) => x.id !== c.id); }), { icon: 'trash' })));
      }), button('Connect to a topic', () => view.connectFromList(), { icon: 'connector' })),
    ],
  };
}
