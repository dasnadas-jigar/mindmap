// One table of everything the app can do. Shortcuts, toolbars, menus, the palette and the help screen all read it.
// run({ ed, view }, key). "Mod" is Ctrl on Windows and Linux, Cmd on Mac. native: the browser's own event does the work.
import { walk } from '../core/model.js';

const set = (key, on = true) => ({ ed }) => { const n = ed.node(); if (n) ed.style({ [key]: ed.r.styles.get(n.id).style[key] === on ? (on === true ? false : null) : on }, 'Text style'); };
const size = (d) => ({ ed }) => ed.patch('Text size', (n) => { n.style = { ...n.style, fontSize: Math.min(72, Math.max(8, ed.r.styles.get(n.id).style.fontSize + d)) }; });
const C = (id, group, title, icon, keys, run, extra = {}) => ({ id, group, title, icon, keys: [].concat(keys || []), run, ...extra });

export const COMMANDS = [
  C('child', 'Build', 'Add child', 'child', 'Tab', ({ ed }) => ed.add('child')),
  C('sibling', 'Build', 'Add sibling below', 'sibling', 'Enter', ({ ed }) => ed.add('sibling')),
  C('above', 'Build', 'Add sibling above', 'up', 'Shift+Enter', ({ ed }) => ed.add('above')),
  C('parent', 'Build', 'Insert parent', 'back', 'Shift+Tab', ({ ed }) => ed.add('parent')),
  C('root', 'Build', 'Add separate main topic', 'root', 'Mod+D', ({ ed }) => ed.add('root')),
  C('edit', 'Build', 'Edit text', 'edit', ['Space', 'F2'], ({ ed }) => ed.startEdit()),
  C('delete', 'Build', 'Delete', 'trash', ['Delete', 'Backspace'], ({ ed }) => ed.removeSelected()),
  C('moveup', 'Build', 'Move up', 'up', 'Mod+ArrowUp', ({ ed }) => ed.reorder(-1)),
  C('movedown', 'Build', 'Move down', 'down', 'Mod+ArrowDown', ({ ed }) => ed.reorder(1)),
  C('moveto', 'Build', 'Move to another topic…', 'child', 'Alt+M', ({ view }) => view.moveTo()),
  C('flip', 'Build', 'Switch side', 'redo', 'Alt+K', ({ ed }) => ed.flipSide()),
  C('detach', 'Build', 'Detach as separate topic', 'split', 'D', ({ ed }) => ed.detach()),
  C('split', 'Build', 'Split branch into a linked map', 'split', null, ({ view }) => view.splitMap()),

  C('undo', 'Edit', 'Undo', 'undo', ['Mod+Z', 'U'], ({ ed }) => ed.undo()),
  C('redo', 'Edit', 'Redo', 'redo', ['Mod+Shift+Z', 'Mod+Y', 'R'], ({ ed }) => ed.redo()),
  C('copy', 'Edit', 'Copy', 'copy', 'Mod+C', ({ ed }) => ed.copy(), { native: true }),
  C('cut', 'Edit', 'Cut', 'copy', 'Mod+X', ({ ed }) => ed.cut(), { native: true }),
  C('paste', 'Edit', 'Paste', 'import', 'Mod+V', ({ ed }) => ed.paste(), { native: true }),
  C('duplicate', 'Edit', 'Duplicate', 'copy', 'Mod+Shift+D', ({ ed }) => ed.duplicate()),
  C('copystyle', 'Edit', 'Copy style', 'style', 'Mod+Alt+C', ({ ed, view }) => { view.styleClip = structuredClone(ed.node()?.style || {}); view.say('Style copied.'); }),
  C('pastestyle', 'Edit', 'Paste style', 'style', 'Mod+Alt+V', ({ ed, view }) => (view.styleClip ? ed.patch('Paste style', (n) => { n.style = structuredClone(view.styleClip); }) : view.say('Copy a style first.'))),
  C('save', 'Edit', 'Save now', 'cloud', 'Mod+S', ({ view }) => view.saveNow()),

  C('left', 'Select', 'Select left', null, 'ArrowLeft', ({ ed }) => ed.go('left'), { hidden: true }),
  C('right', 'Select', 'Select right', null, 'ArrowRight', ({ ed }) => ed.go('right'), { hidden: true }),
  C('up', 'Select', 'Select up', null, 'ArrowUp', ({ ed }) => ed.go('up'), { hidden: true }),
  C('down', 'Select', 'Select down', null, 'ArrowDown', ({ ed }) => ed.go('down'), { hidden: true }),
  C('xleft', 'Select', 'Extend selection left', null, 'Shift+ArrowLeft', ({ ed }) => ed.go('left', true), { hidden: true }),
  C('xright', 'Select', 'Extend selection right', null, 'Shift+ArrowRight', ({ ed }) => ed.go('right', true), { hidden: true }),
  C('xup', 'Select', 'Extend selection up', null, 'Shift+ArrowUp', ({ ed }) => ed.go('up', true), { hidden: true }),
  C('xdown', 'Select', 'Extend selection down', null, 'Shift+ArrowDown', ({ ed }) => ed.go('down', true), { hidden: true }),
  C('all', 'Select', 'Select everything', 'group', 'Mod+A', ({ ed }) => ed.selectWhere(() => true)),
  C('branch', 'Select', 'Select branch', 'group', '{', ({ ed }) => { const s = new Set(); if (ed.node()) walk([ed.node()], (n) => { s.add(n.id); }); ed.selectWhere((e) => s.has(e.node.id)); }),
  C('descendants', 'Select', 'Select everything below', 'group', '[', ({ ed }) => { const s = new Set(); walk(ed.node()?.children || [], (n) => { s.add(n.id); }); ed.selectWhere((e) => s.has(e.node.id)); }),
  C('siblings', 'Select', 'Select siblings', 'group', '=', ({ ed }) => { const p = ed.index.get(ed.primary)?.parent; ed.selectWhere((e) => e.parent === p); }),
  C('only', 'Select', 'Select only this topic', 'focus', '.', ({ ed }) => ed.primary && ed.select([ed.primary])),
  C('level', 'Select', 'Select whole level 1–9', 'group', ['1', '2', '3', '4', '5', '6', '7', '8', '9'], ({ ed }, key) => ed.selectWhere((e) => e.depth === Number(key || 1))),
  C('home', 'Select', 'Go to main topic', 'root', ['0', 'Home'], ({ ed }) => ed.select([ed.focus || ed.doc.roots[0].id], undefined, { center: true })),

  C('image', 'Insert', 'Image', 'image', 'I', ({ view }) => view.addImage()),
  C('attachment', 'Insert', 'Attach file', 'clip', 'A', ({ view }) => view.attachment()),
  C('note', 'Insert', 'Note', 'note', 'N', ({ view }) => view.panel('details', 'note')),
  C('link', 'Insert', 'Link', 'link', 'L', ({ view }) => view.panel('details', 'link')),
  C('openlink', 'Insert', 'Open link', 'link', 'Mod+Enter', ({ ed, view }) => view.openLink(ed.node()?.link)),
  C('stickers', 'Insert', 'Stickers', 'sticker', 'Shift+S', ({ view }) => view.panel('details', 'stickers')),
  C('tags', 'Insert', 'Tags', 'tag', 'Shift+L', ({ view }) => view.panel('details', 'tags')),
  C('progress', 'Insert', 'Cycle to do / doing / done', 'progress', 'P', ({ ed }) => ed.patch('Progress', (n) => { n.progress = n.progress == null ? 0 : n.progress < 50 ? 50 : n.progress < 100 ? 100 : null; })),
  C('connector', 'Insert', 'Connect to another topic', 'connector', 'Alt+C', ({ ed }) => ed.startConnect()),
  C('group', 'Insert', 'Group branch', 'group', 'Alt+G', ({ ed }) => ed.patch('Group', (n) => { n.group = n.group ? null : { title: '' }; })),
  C('summary', 'Insert', 'Summary bracket', 'summary', 'Alt+S', ({ ed, view }) => { const on = ed.node()?.summary == null; ed.patch('Summary', (n) => { n.summary = on ? 'Summary' : null; }); if (on) view.panel('details', 'summary'); }),
  C('bookmark', 'Insert', 'Bookmark', 'bookmark', 'B', ({ ed }) => ed.patch('Bookmark', (n) => { n.bookmark = !n.bookmark; })),

  C('styles', 'Style', 'Themes and style', 'style', 'Alt+Y', ({ view }) => view.panel('style')),
  C('color', 'Style', 'Topic color', 'color', 'Shift+Space', ({ view }) => view.panel('style', 'node')),
  C('bigger', 'Style', 'Larger text', 'plus', 'T', size(2)),
  C('smaller', 'Style', 'Smaller text', 'zoomout', 'Shift+T', size(-2)),
  C('resetsize', 'Style', 'Reset text size', 'edit', 'Alt+T', ({ ed }) => ed.style({ fontSize: null }, 'Text size')),
  C('bold', 'Style', 'Bold', 'bold', 'Mod+B', ({ ed }) => { const n = ed.node(); if (n) ed.style({ weight: ed.r.styles.get(n.id).style.weight >= 600 ? 400 : 700 }, 'Bold'); }),
  C('italic', 'Style', 'Italic', 'italic', 'Mod+I', set('italic')),
  C('alignleft', 'Style', 'Align left', 'menu', 'Mod+Shift+L', ({ ed }) => ed.style({ align: 'left' })),
  C('aligncenter', 'Style', 'Align center', 'menu', 'Mod+Shift+E', ({ ed }) => ed.style({ align: 'center' })),
  C('alignright', 'Style', 'Align right', 'menu', null, ({ ed }) => ed.style({ align: 'right' })),
  C('clearstyle', 'Style', 'Clear topic style', 'close', null, ({ ed }) => ed.patch('Clear style', (n) => { n.style = {}; })),
  C('savetemplate', 'Style', 'Save as template…', 'template', null, ({ view }) => view.saveTemplate()),

  C('fold', 'View', 'Collapse or expand', 'fold', ['F', '/'], ({ ed }) => ed.fold([...ed.sel])),
  C('hidelevel', 'View', 'Hide one level', 'fold', 'Alt+F', ({ ed }) => ed.foldLevel(false)),
  C('showlevel', 'View', 'Show one level', 'plus', 'Shift+F', ({ ed }) => ed.foldLevel(true)),
  C('collapseall', 'View', 'Collapse all', 'fold', null, ({ ed }) => ed.foldAll(1)),
  C('expandall', 'View', 'Expand all', 'plus', null, ({ ed }) => ed.foldAll(Infinity)),
  C('zoomin', 'View', 'Zoom in', 'zoomin', ['Z', 'Mod+=', 'Mod++'], ({ ed }) => ed.r.zoomTo(ed.r.view.k * 1.2, undefined, undefined, true)),
  C('zoomout', 'View', 'Zoom out', 'zoomout', ['Shift+Z', 'Mod+-'], ({ ed }) => ed.r.zoomTo(ed.r.view.k / 1.2, undefined, undefined, true)),
  C('fit', 'View', 'Fit map to screen', 'fit', 'Mod+0', ({ ed }) => ed.r.fit()),
  C('outline', 'View', 'Outline', 'outline', 'Alt+O', ({ view }) => view.toggleOutline()),
  C('focus', 'View', 'Focus on this branch', 'focus', 'Alt+B', ({ ed }) => ed.setFocus(ed.focus ? null : ed.primary)),
  C('zen', 'View', 'Zen mode', 'present', 'Alt+Z', ({ view }) => view.zen()),
  C('find', 'View', 'Find and filter', 'search', 'Mod+F', ({ view }) => view.find()),
  C('measures', 'View', 'Measurements', 'measure', 'M', ({ view }) => view.panel('measures')),
  C('storyboard', 'View', 'Storyboard', 'template', 'S', ({ view }) => view.panel('storyboard')),
  C('present', 'View', 'Present', 'present', 'Alt+P', ({ view }) => view.present()),
  C('history', 'View', 'Version history', 'history', null, ({ view }) => view.panel('history')),
  C('palette', 'View', 'Command palette', 'search', 'Mod+K', ({ view }) => view.palette()),
  C('help', 'View', 'Keyboard shortcuts', 'keyboard', ['?', 'F1'], ({ view }) => view.help()),
  C('escape', 'View', 'Back out, then go to main topic', null, 'Escape', ({ view }) => view.escape(), { hidden: true }),
];
export const byId = Object.fromEntries(COMMANDS.map((c) => [c.id, c]));

/** Presets list only what differs from the table above. */
export const PRESETS = {
  mindmup: { name: 'MindMup', keys: {} },
  freemind: {
    name: 'FreeMind', keys: {
      child: ['Insert', 'Tab'], edit: ['F2'], fold: ['Space'], color: ['Alt+C'], connector: ['Alt+L'], image: ['Alt+K'], flip: ['Alt+J'], link: ['Mod+K'], palette: ['Mod+Shift+P'],
      group: ['Mod+Shift+B'], bigger: ['Mod+L'], smaller: ['Mod+M'], zoomout: ['Alt+ArrowUp', 'Mod+-'], zoomin: ['Alt+ArrowDown', 'Mod+=', 'Mod++'], home: ['Home'], root: ['Alt+R'], duplicate: ['Mod+D'],
      undo: ['Mod+Z'], redo: ['Mod+Y', 'Mod+Shift+Z'],
    },
  },
};
