// Style panel: Themes, whole-map styling, and the selected node.
import { h, pickFiles } from '../ui/dom.js';
import { button, iconButton, field, select, toggle, slider, color, thumb, dialog, menu, oops } from '../ui/ui.js';
import { THEMES, FONTS, SHAPES, CONNECTORS, PATTERNS, LEVEL_NAMES } from '../core/themes.js';
import { RULE_FIELDS, STATUS } from '../core/rules.js';
import { LAYOUTS, applyStyling, walk, uid } from '../core/model.js';
import { previewDoc } from '../core/starters.js';

const thumbs = new Map();
/** Theme miniatures are drawn once. */
export function themeThumb(theme, layout) {
  const key = JSON.stringify([theme, layout]);
  if (!thumbs.has(key)) thumbs.set(key, thumb(previewDoc(theme, layout)));
  return thumbs.get(key).cloneNode(true);
}
const WEIGHTS = { 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold' };
const nearest = (w) => Object.keys(WEIGHTS).reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));

/** Apply a theme or template, asking about hand-made node styles only when there are some. */
export async function applyLook(ed, t, app) {
  let own = 0, keep = true;
  walk(ed.doc.roots, (n) => { if (Object.keys(n.style).length) own++; });
  if (own) {
    keep = await dialog({
      title: 'Keep your node styles?', body: h('p', null, `${own} node${own > 1 ? 's have' : ' has'} its own styling. Keep it on top of the new look, or reset everything to match?`),
      actions: [{ label: 'Reset to new look', value: false }, { label: 'Keep my styles', value: true, kind: 'primary' }],
    });
    if (keep === null) return;
  }
  const bg = t.kind === 'template' ? await app.borrowBackground(t, ed.doc) : null;
  ed.change('Apply look', (d) => {
    applyStyling(d, t, keep);
    if (bg) { d.assets[bg.id] = bg.meta; d.backgroundImage = { asset: bg.id, opacity: bg.opacity }; }
  });
}

function styleControls(s, set) {
  return [
    field('Shape', select(SHAPES, s.shape, (v) => set({ shape: v }))),
    field('Fill', color(s.fill, (v, done) => set({ fill: v }, done), { branch: 'Branch', soft: 'Soft', none: 'None' }, 'Fill color')),
    field('Text', color(s.text, (v, done) => set({ text: v }, done), { auto: 'Auto', branch: 'Branch' }, 'Text color')),
    field('Border', color(s.border, (v, done) => set({ border: v, ...(v !== 'none' && !s.borderWidth ? { borderWidth: 1.5 } : {}) }, done), { branch: 'Branch', none: 'None' }, 'Border color')),
    field('Border width', slider(s.borderWidth, 0, 8, 0.5, (v) => set({ borderWidth: v }, false), ' px', 'Border width')),
    field('Text size', slider(s.fontSize, 8, 72, 0.5, (v) => set({ fontSize: v }, false), ' px', 'Text size')),
    field('Weight', select(WEIGHTS, nearest(s.weight), (v) => set({ weight: Number(v) }))),
    field('Align', select({ left: 'Left', center: 'Center', right: 'Right' }, s.align, (v) => set({ align: v }))),
    h('div', { class: 'row' }, toggle('Italic', s.italic, (v) => set({ italic: v })), toggle('Shadow', s.shadow, (v) => set({ shadow: v }))),
  ];
}

function themesTab({ ed, view, app }) {
  const mine = h('div', { class: 'cards small' }, h('p', { class: 'muted' }, 'Loading…'));
  app.templates().then((list) => {
    mine.replaceChildren(...(list.length ? list.map(({ doc }) => h('div', { class: 'theme-card' },
      h('button', { type: 'button', class: 'theme-pick', onclick: () => applyLook(ed, doc, app).catch(oops), title: `Apply ${doc.title}` }, themeThumb(doc.theme, doc.layout), h('span', null, doc.title)),
      iconButton('more', `More for ${doc.title}`, (e) => menu(e.currentTarget, [
        { label: 'Update from this map', icon: 'redo', run: () => app.updateTemplate(doc, ed.doc).then(() => view.refresh(), oops) },
        { label: 'Rename', icon: 'edit', run: () => app.rename(doc.id).then(() => view.refresh()) },
        { label: 'Duplicate', icon: 'copy', run: () => app.duplicate(doc.id).then(() => view.refresh(), oops) },
        { label: 'Download file', icon: 'export', run: () => app.exportJson(doc) }, '-',
        { label: 'Delete', icon: 'trash', danger: true, run: () => app.remove(doc.id).then(() => view.refresh()) },
      ])))) : [h('p', { class: 'muted' }, 'None yet. Style a map the way you like, then save it here to reuse on any map.')]));
  }, oops);
  return [
    h('section', null, h('h3', null, 'My templates'), mine,
      h('div', { class: 'row' }, button('Save current look', () => view.saveTemplate(), { icon: 'template', kind: 'primary' }),
        button('Load file', async () => {
          const [f] = await pickFiles('.json,application/json');
          if (f) app.importTemplate(f).then((t) => applyLook(ed, t, app)).then(() => view.refresh(), oops);
        }, { icon: 'import' }))),
    h('section', null, h('h3', null, 'Built-in themes'), h('div', { class: 'cards small' }, THEMES.map((t) => h('div', { class: 'theme-card' },
      h('button', { type: 'button', class: 'theme-pick', 'aria-pressed': String(ed.doc.theme.id === t.id && ed.doc.theme.name === t.name), onclick: () => applyLook(ed, t, app) }, themeThumb(t), h('span', null, t.name)))))),
  ];
}

function mapTab({ ed, view }) {
  const { theme, layout, rules, backgroundImage: bg } = ed.doc;
  const set = (fn, key = null) => ed.change('Map style', (d) => { fn(d.theme, d); }, { merge: key });
  return [
    h('section', null, h('h3', null, 'Layout'), field('Arrange as', select(LAYOUTS, layout, (v) => { set((t, d) => { d.layout = v; }); ed.r.fit(); }))),
    h('section', null, h('h3', null, 'Background'),
      field('Color', color(theme.background, (v) => set((t) => { t.background = v; }, 'bg'), {}, 'Background color')),
      field('Blend to', color(theme.background2, (v) => set((t) => { t.background2 = v === 'off' ? null : v; }, 'bg2'), theme.background2 ? { off: 'Remove' } : {}, 'Second background color')),
      field('Pattern', select(PATTERNS, theme.pattern, (v) => set((t) => { t.pattern = v; }))),
      theme.pattern !== 'none' && field('Pattern color', color(theme.patternColor, (v) => set((t) => { t.patternColor = v; }, 'pc'), {}, 'Pattern color')),
      bg ? [field('Image strength', slider(Math.round(bg.opacity * 100), 5, 100, 5, (v) => set((t, d) => { d.backgroundImage = { ...d.backgroundImage, opacity: v / 100 }; }, 'bgo'), '%', 'Background image strength')), button('Remove image', () => set((t, d) => { d.backgroundImage = null; }), { icon: 'trash' })]
        : button('Add background image', () => view.backgroundImage(), { icon: 'image' })),
    h('section', null, h('h3', null, 'Text and branches'),
      field('Font', select(FONTS, theme.font, (v) => set((t) => { t.font = v; }))),
      h('div', { class: 'field' }, h('span', null, 'Branch colors'), h('span', { class: 'palette' }, theme.palette.map((c, i) => h('input', { type: 'color', value: c, 'aria-label': `Branch color ${i + 1}`, oninput: (e) => set((t) => { t.palette[i] = e.target.value; }, `p${i}`) })),
        theme.palette.length < 12 && iconButton('plus', 'Add color', () => set((t) => { t.palette.push(t.palette.at(-1)); })), theme.palette.length > 1 && iconButton('zoomout', 'Remove last color', () => set((t) => { t.palette.pop(); })))),
      field('Lines', select(CONNECTORS, theme.connector.type, (v) => set((t) => { t.connector.type = v; }))),
      field('Line width', slider(theme.connector.width, 0.5, 20, 0.5, (v) => set((t) => { t.connector.width = v; }, 'cw'), ' px', 'Line width')),
      field('Line color', color(theme.connector.color, (v) => set((t) => { t.connector.color = v; }, 'cc'), { branch: 'Branch' }, 'Line color')),
      h('div', { class: 'row' }, toggle('Dashed', theme.connector.dash, (v) => set((t) => { t.connector.dash = v; })), toggle('Glow', theme.glow, (v) => set((t) => { t.glow = v; })))),
    h('section', null, h('h3', null, 'Style by level'), LEVEL_NAMES.map((name, i) => h('details', { open: view.openLevel === i, ontoggle: (e) => { if (e.target.open) view.openLevel = i; else if (view.openLevel === i) view.openLevel = null; } }, h('summary', null, name),
      styleControls(theme.levels[i], (p, done) => set((t) => { Object.assign(t.levels[i], p); }, done === false ? `l${i}${Object.keys(p)[0]}` : null))))),
    h('section', null, h('h3', null, 'Automatic rules'), h('p', { class: 'muted' }, 'Style nodes that match a condition. Lower rules win.'),
      rules.map((r, i) => h('div', { class: 'rule' },
        h('div', { class: 'row' }, select(RULE_FIELDS, r.field, (v) => set((t, d) => { Object.assign(d.rules[i], { field: v, value: v === 'status' ? 'done' : v === 'level' ? '1' : '' }); }), { 'aria-label': 'Condition' }),
          r.field === 'status' ? select(STATUS, r.value, (v) => set((t, d) => { d.rules[i].value = v; }), { 'aria-label': 'Status' })
            : h('input', { type: 'text', value: r.value, 'aria-label': 'Value', placeholder: 'Value', onchange: (e) => set((t, d) => { d.rules[i].value = e.target.value.trim(); }) }),
          iconButton('trash', 'Delete rule', () => set((t, d) => { d.rules.splice(i, 1); }))),
        field('Fill', color(r.style.fill || 'keep', (v) => set((t, d) => { ruleSet(d.rules[i], 'fill', v); }, `rf${i}`), { keep: 'Keep' }, 'Rule fill')),
        field('Text', color(r.style.text || 'keep', (v) => set((t, d) => { ruleSet(d.rules[i], 'text', v); }, `rt${i}`), { keep: 'Keep' }, 'Rule text')),
        h('div', { class: 'row' }, toggle('Fade', r.style.opacity != null, (v) => set((t, d) => { ruleSet(d.rules[i], 'opacity', v ? 0.45 : 'keep'); })), toggle('Strike', !!r.style.strike, (v) => set((t, d) => { ruleSet(d.rules[i], 'strike', v || 'keep'); })),
          toggle('Bold', r.style.weight != null, (v) => set((t, d) => { ruleSet(d.rules[i], 'weight', v ? 700 : 'keep'); }))))),
      button('Add rule', () => set((t, d) => { d.rules.push({ id: uid(), field: 'status', value: 'done', style: { opacity: 0.45, strike: true } }); }), { icon: 'plus' })),
  ];
}
const ruleSet = (r, k, v) => { if (v === 'keep') delete r.style[k]; else r.style[k] = v; };

function nodeTab({ ed }) {
  const n = ed.node();
  if (!n) return [h('p', { class: 'muted' }, 'Select a node to style it.')];
  const s = ed.r.styles.get(n.id).style, raw = { ...s, ...symbolic(ed, n) };
  const set = (p, done) => ed.style(p, 'Style', done === false ? `n${Object.keys(p)[0]}` : null);
  return [
    h('section', null, h('h3', null, ed.sel.size > 1 ? `${ed.sel.size} nodes` : 'This node'),
      field('Branch color', color(n.style.branch || 'theme', (v, done) => set({ branch: v === 'theme' ? null : v }, done), { theme: 'From theme' }, 'Branch color'), 'Colors this node and everything below it.'),
      styleControls(raw, set),
      field('Font', select({ theme: 'From theme', ...FONTS }, n.style.font || 'theme', (v) => set({ font: v === 'theme' ? null : v }))),
      field('Max width', slider(s.maxWidth, 80, 900, 10, (v) => set({ maxWidth: v }, false), ' px', 'Max width')),
      field('Opacity', slider(Math.round((s.opacity ?? 1) * 100), 10, 100, 5, (v) => set({ opacity: v >= 100 ? null : v / 100 }, false), '%', 'Opacity')),
      h('div', { class: 'row' }, toggle('Strikethrough', !!s.strike, (v) => set({ strike: v || null })))),
    button('Clear node style', () => ed.patch('Clear style', (x) => { x.style = {}; }), { icon: 'close', disabled: !Object.keys(n.style).length }),
  ];
}
/** The unresolved values ("branch", "auto") behind a node's look, so the right choice shows as pressed. */
function symbolic(ed, n) {
  const lvl = ed.doc.theme.levels[Math.min(ed.index.get(n.id).depth, ed.doc.theme.levels.length - 1)], out = {};
  for (const k of ['fill', 'text', 'border']) out[k] = n.style[k] ?? lvl[k];
  return out;
}

export function stylePanel(ctx, tab) {
  const { view } = ctx;
  if (tab) view.styleTab = tab;
  const cur = (view.styleTab ||= 'themes'), tabs = { themes: 'Themes', map: 'Map', node: 'Node' };
  return {
    title: 'Style',
    body: [h('div', { class: 'tabs', role: 'tablist' }, Object.entries(tabs).map(([k, name]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === cur), onclick: () => view.panel('style', k, true) }, name))),
      h('div', { role: 'tabpanel', 'aria-label': tabs[cur] }, { themes: themesTab, map: mapTab, node: nodeTab }[cur](ctx))],
  };
}
