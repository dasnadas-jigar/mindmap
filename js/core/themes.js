import { mix, readable, ensureContrast, contrast, isHex } from './color.js';
import { ruleStyle } from './rules.js';

export const FONTS = {
  sans: { name: 'Sans', css: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  humanist: { name: 'Humanist', css: 'Optima, Candara, "Gill Sans", "Trebuchet MS", "Noto Sans", sans-serif' },
  geometric: { name: 'Geometric', css: '"Avenir Next", Avenir, "Century Gothic", Futura, "Segoe UI", sans-serif' },
  rounded: { name: 'Rounded', css: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", Nunito, Quicksand, "Segoe UI", sans-serif' },
  serif: { name: 'Serif', css: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif' },
  slab: { name: 'Slab', css: 'Rockwell, "Roboto Slab", "Sitka Small", Cambria, serif' },
  condensed: { name: 'Condensed', css: '"Bahnschrift SemiCondensed", "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif' },
  mono: { name: 'Mono', css: 'ui-monospace, "Cascadia Code", Consolas, Menlo, monospace' },
  hand: { name: 'Handwritten', css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive' },
};
export const SHAPES = { rect: 'Square', round: 'Rounded', pill: 'Pill', leaf: 'Leaf', underline: 'Underline', plain: 'Plain text' };
export const CONNECTORS = { curve: 'Curve', taper: 'Tapered', elbow: 'Elbow', straight: 'Straight' };
export const PATTERNS = { none: 'None', dots: 'Dots', grid: 'Grid', lines: 'Lines' };
/** Levels 0..7 can be styled; nodes deeper than the last level use its style. */
export const LEVEL_NAMES = ['Main node', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'Level 5', 'Level 6', 'Level 7 and deeper'];

// fill: hex | none | branch | soft     text: hex | auto | branch     border: hex | none | branch
const L = (shape, fill, text, border, fontSize, weight, extra = {}) =>
  ({ shape, fill, text, border, borderWidth: border === 'none' ? 0 : 1.5, fontSize, weight, italic: false, shadow: false, align: 'center', ...extra });
const T = (id, name, background, rest) => ({
  id, name, background, background2: null, pattern: 'none', patternColor: '#888888', glow: false, ...rest,
  connector: { type: 'curve', width: 2, color: 'branch', dash: false, ...rest.connector },
  levels: [...rest.levels, ...deeperLevels(rest.levels.at(-1), [background, rest.background2].filter(Boolean))],
});
/** Levels below the last one a theme defines: each a step smaller, lighter and softer in color, always readable. */
function deeperLevels(last, bgs) {
  const steps = LEVEL_NAMES.length - 4, lineOnly = last.shape === 'underline';
  const worst = (c) => Math.min(...bgs.map((b) => contrast(c, b)));
  const soften = (k) => { // fade toward the background until contrast drops by k steps, never below 4.6
    const goal = worst(last.text) - (worst(last.text) - 4.6) * (k / steps);
    let lo = 0, hi = 1;
    for (let n = 0; n < 20; n++) { const m = (lo + hi) / 2; if (worst(mix(last.text, bgs[0], m)) >= goal) lo = m; else hi = m; }
    return mix(last.text, bgs[0], lo);
  };
  return Array.from({ length: steps }, (_, j) => {
    const k = j + 1;
    return {
      ...last, shape: lineOnly ? 'plain' : last.shape, border: lineOnly ? 'none' : last.border, borderWidth: lineOnly ? 0 : last.borderWidth,
      fontSize: Math.max(10, last.fontSize - 0.5 * k), weight: Math.round(last.weight - (last.weight - 300) * (k / steps)), text: soften(k),
    };
  });
}
const left = { align: 'left' };

export const THEMES = [
  T('nordic', 'Nordic', '#fafafb', {
    pattern: 'dots', patternColor: '#e3e4e9', font: 'sans', palette: ['#2f5fde', '#0b7a70', '#7a4fd0', '#b4531a', '#b02e62', '#4a6b12'],
    connector: { type: 'curve', width: 1.75 },
    levels: [L('round', '#1b2230', '#ffffff', 'none', 19, 600, { shadow: true }), L('round', 'branch', 'auto', 'none', 14.5, 600),
      L('round', '#ffffff', '#23272f', '#dcdee4', 13.5, 500, { borderWidth: 1, ...left }), L('plain', 'none', '#474d59', 'none', 13, 400, left)],
  }),
  T('aurora', 'Aurora', '#101430', {
    background2: '#1d3a4a', font: 'sans', palette: ['#5eead4', '#a5b4fc', '#f0abfc', '#fcd34d', '#7dd3fc', '#fda4af'],
    connector: { type: 'curve', width: 2 },
    levels: [L('pill', '#e8fff8', '#10243a', 'none', 20, 700, { shadow: true }), L('pill', 'branch', 'auto', 'none', 15, 650),
      L('round', 'soft', 'branch', 'none', 13.5, 500, left), L('plain', 'none', '#d5dcf2', 'none', 13, 400, left)],
  }),
  T('paper', 'Paper', '#faf5ea', {
    font: 'serif', palette: ['#9c3d2e', '#2f5d62', '#8a6414', '#5b4a7a', '#4c6b34', '#a14a68'],
    connector: { type: 'curve', width: 1.5 },
    levels: [L('rect', 'none', '#2a231b', '#2a231b', 21, 600, { borderWidth: 3 }), L('plain', 'none', 'branch', 'none', 16, 600),
      L('plain', 'none', '#3a3126', 'none', 14, 400, left), L('plain', 'none', '#4a4033', 'none', 13.5, 400, { italic: true, ...left })],
  }),
  T('sunset', 'Sunset', '#fff3ea', {
    background2: '#ffdfd6', font: 'humanist', palette: ['#c53d50', '#e07a2f', '#8f3b76', '#c9a227', '#b5446e', '#5f4b8b'],
    connector: { type: 'taper', width: 4 },
    levels: [L('pill', '#5a1f4a', '#fff3ea', 'none', 20, 700, { shadow: true }), L('leaf', 'branch', 'auto', 'none', 15, 650),
      L('leaf', '#fffaf6', '#51263f', 'branch', 13.5, 500, left), L('plain', 'none', '#5d3346', 'none', 13.5, 400, left)],
  }),
  T('forest', 'Forest', '#eef2e4', {
    font: 'slab', palette: ['#386641', '#7a5c2e', '#4a7350', '#9a4d2b', '#2f6f6d', '#7d7a1f'],
    connector: { type: 'taper', width: 5 },
    levels: [L('leaf', '#24402c', '#f3f7e8', 'none', 20, 650, { shadow: true }), L('leaf', 'branch', 'auto', 'none', 15, 600),
      L('round', '#fbfcf5', '#2b3a2c', 'branch', 13.5, 500, left), L('plain', 'none', '#334433', 'none', 13, 400, left)],
  }),
  T('ocean', 'Ocean', '#0b2239', {
    background2: '#0f3d56', font: 'sans', palette: ['#4cc9f0', '#80ffdb', '#ffd166', '#ff9b85', '#b8c0ff', '#90e0a0'],
    connector: { type: 'curve', width: 2 },
    levels: [L('round', '#4cc9f0', '#06233a', 'none', 20, 700, { shadow: true }), L('pill', '#0d3350', '#f1fbff', 'branch', 15, 600, { borderWidth: 1.5 }),
      L('round', '#143f5e', '#dff3fb', 'none', 13.5, 500, left), L('plain', 'none', '#c5e2ef', 'none', 13, 400, left)],
  }),
  T('candy', 'Pastel', '#fffafd', {
    font: 'rounded', palette: ['#ff8fab', '#90caf9', '#a5d6a7', '#ffd54f', '#ce93d8', '#ffab91'],
    connector: { type: 'curve', width: 2.5 },
    levels: [L('pill', '#4a2c5a', '#ffffff', 'none', 20, 700), L('pill', 'branch', 'auto', 'none', 15, 700),
      L('pill', 'soft', '#40304a', 'none', 13.5, 600), L('pill', 'none', '#4a3a54', 'branch', 13, 500, { borderWidth: 1 })],
  }),
  T('mono', 'Mono', '#ffffff', {
    font: 'condensed', palette: ['#111111'], connector: { type: 'elbow', width: 1.5, color: '#111111' },
    levels: [L('rect', '#111111', '#ffffff', 'none', 21, 700), L('rect', 'none', '#111111', '#111111', 15, 700, { borderWidth: 2 }),
      L('plain', 'none', '#111111', 'none', 14, 500, left), L('plain', 'none', '#3a3a3a', 'none', 13.5, 400, left)],
  }),
  T('blueprint', 'Blueprint', '#12407a', {
    pattern: 'grid', patternColor: '#2a5a98', font: 'mono', palette: ['#ffffff', '#ffe08a', '#9be7ff', '#ffb4a2', '#c3f0b2'],
    connector: { type: 'elbow', width: 1.5, dash: true },
    levels: [L('rect', '#12407a', '#ffffff', '#ffffff', 18, 700, { borderWidth: 3 }), L('rect', '#12407a', 'branch', 'branch', 14, 600, { borderWidth: 2 }),
      L('rect', '#12407a', '#eaf3ff', 'branch', 13, 400, { borderWidth: 1, ...left }), L('plain', '#12407a', '#dbe9ff', 'none', 13, 400, left)],
  }),
  T('neon', 'Neon', '#08080c', {
    font: 'geometric', glow: true, palette: ['#ff2e93', '#00e5ff', '#b6ff3c', '#ffb800', '#9d7bff'],
    connector: { type: 'straight', width: 2 },
    levels: [L('round', '#08080c', '#ffffff', '#ffffff', 20, 700, { borderWidth: 2.5 }), L('round', '#08080c', 'branch', 'branch', 15, 650, { borderWidth: 2 }),
      L('round', 'soft', '#f1f1f6', 'none', 13.5, 500, left), L('plain', 'none', '#c9c9d6', 'none', 13, 400, left)],
  }),
];
export const defaultTheme = () => structuredClone(THEMES[0]);
export const isDark = (theme) => readable(theme.background) === '#ffffff';

const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const color = (v, words, d) => (isHex(v) || words.includes(v) ? v : d);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const STYLE = {
  shape: (v) => oneOf(v, Object.keys(SHAPES)), fill: (v) => color(v, ['none', 'branch', 'soft']), text: (v) => color(v, ['auto', 'branch']),
  border: (v) => color(v, ['none', 'branch']), branch: (v) => color(v, []), borderWidth: (v) => num(v, 0, 8), fontSize: (v) => num(v, 8, 72),
  weight: (v) => num(v, 100, 900), maxWidth: (v) => num(v, 80, 900), opacity: (v) => num(v, 0.1, 1),
  italic: bool, strike: bool, shadow: bool, align: (v) => oneOf(v, ['left', 'center', 'right']), font: (v) => oneOf(v, Object.keys(FONTS)),
};
/** Keep only known style keys with valid values. */
export function cleanStyle(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const k in STYLE) {
      const v = raw[k] == null ? undefined : STYLE[k](raw[k]);
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}
/** Level styles that earlier versions of the built-in themes shipped (underlines, then hand-made deep levels).
 * A saved map still carrying one exactly gets the current style for that level instead. */
const RETIRED = {
  nordic: { 4: 'underline none #3d4350 branch 12.5 400', 5: 'plain none branch none 12.5 500', 6: 'round soft #2b303a none 12 400', 7: 'plain none #5f6673 none 11.5 400' },
  aurora: { 4: 'underline none #c3cbe6 branch 12.5 400', 5: 'plain none branch none 12.5 500', 6: 'pill soft auto none 12 400', 7: 'plain none #a9b2d4 none 11.5 400' },
  paper: { 1: 'underline none branch branch 16 600', 2: 'underline none #3a3126 branch 14 400', 4: 'plain none branch none 13 500', 5: 'underline none #4a4033 branch 12.5 400', 6: 'plain none #5a4f40 none 12.5 400', 7: 'plain none #6b604f none 12 400' },
  sunset: { 4: 'leaf soft #51263f none 12.5 500', 5: 'plain none branch none 12.5 500', 6: 'underline none #5d3346 branch 12 400', 7: 'plain none #74505f none 11.5 400' },
  forest: { 3: 'underline none #334433 branch 13 400', 4: 'plain none branch none 12.5 600', 5: 'leaf soft #2b3a2c none 12.5 500', 6: 'plain none #3d4a3d none 12 400', 7: 'plain none #556155 none 11.5 400' },
  ocean: { 4: 'pill none branch branch 12.5 500', 5: 'plain none #b0d3e3 none 12.5 400', 6: 'round #10304a #dff3fb none 12 400', 7: 'plain none #9cc2d4 none 11.5 400' },
  candy: { 4: 'pill soft #40304a none 12.5 500', 5: 'plain none branch none 12.5 600', 6: 'pill none #4a3a54 branch 12 400', 7: 'plain none #6a5a74 none 11.5 400' },
  mono: { 2: 'underline none #111111 #111111 14 500', 4: 'underline none #222222 #111111 13 400', 5: 'plain none #3a3a3a none 12.5 600', 6: 'plain none #555555 none 12.5 400', 7: 'plain none #666666 none 12 400' },
  blueprint: { 4: 'rect #12407a branch branch 12.5 400', 5: 'underline none #eaf3ff branch 12.5 400', 6: 'plain none #c6dbff none 12 400', 7: 'plain none #b3cdf5 none 11.5 400' },
  neon: { 4: 'round #08080c branch branch 12.5 500', 5: 'plain none branch none 12.5 500', 6: 'round soft #f1f1f6 none 12 400', 7: 'plain none #a4a4b4 none 11.5 400' },
};
const signature = (l) => [l.shape, l.fill, l.text, l.border, l.fontSize, l.weight].join(' ');
export function cleanTheme(raw) {
  const d = defaultTheme();
  if (!raw || typeof raw !== 'object') return d;
  const c = raw.connector || {};
  const levels = Array.isArray(raw.levels) ? raw.levels.slice(0, LEVEL_NAMES.length) : [];
  // Older maps saved fewer levels. A built-in theme supplies its own deeper levels; otherwise they continue from the last saved one.
  const deeper = THEMES.find((t) => t.id === raw.id)?.levels || [];
  const palette = Array.isArray(raw.palette) ? raw.palette.filter(isHex).slice(0, 12) : [];
  return {
    id: String(raw.id || 'custom').slice(0, 80), name: String(raw.name || 'Custom').slice(0, 80),
    background: isHex(raw.background) ? raw.background : d.background, background2: isHex(raw.background2) ? raw.background2 : null,
    pattern: oneOf(raw.pattern, Object.keys(PATTERNS), 'none'), patternColor: isHex(raw.patternColor) ? raw.patternColor : '#888888',
    glow: raw.glow === true, font: oneOf(raw.font, Object.keys(FONTS), 'sans'), palette: palette.length ? palette : d.palette,
    connector: { type: oneOf(c.type, Object.keys(CONNECTORS), 'curve'), width: num(c.width, 0.5, 20, 2), color: color(c.color, ['branch'], 'branch'), dash: c.dash === true },
    levels: d.levels.map((base, i) => {
      const own = i < levels.length ? cleanStyle(levels[i]) : null;
      if (own && deeper[i] && RETIRED[raw.id]?.[i] === signature({ ...base, ...own })) return { ...deeper[i] };
      return { ...base, ...(own || cleanStyle(deeper[i] || levels.at(-1))) };
    }),
  };
}

/** Turn symbolic style values into concrete colours. */
export function concrete(theme, s, branch) {
  const bg = theme.background;
  const fill = s.fill === 'branch' ? branch : s.fill === 'soft' ? mix(branch, bg, 0.8) : s.fill;
  const behind = fill === 'none' ? [bg, theme.background2].filter(Boolean) : [fill];
  const text = s.text === 'auto' ? readable(behind[0]) : s.text === 'branch' ? ensureContrast(branch, behind) : s.text;
  return { font: theme.font, maxWidth: 280, ...s, fill, text, border: s.border === 'branch' ? branch : s.border, branch };
}

/** Resolve the final look of every node. Returns Map id -> { node, parent, root, depth, style }. */
export function resolveStyles(doc) {
  const out = new Map(), { theme } = doc;
  const visit = (node, parent, root, depth, branch) => {
    const rule = doc.rules?.length ? ruleStyle(doc.rules, node, depth) : null;
    const set = node.style?.branch || rule?.branch;
    const own = set || branch;
    const style = concrete(theme, { ...theme.levels[Math.min(depth, theme.levels.length - 1)], ...rule, ...node.style }, own);
    out.set(node.id, { node, parent, root, depth, style });
    node.children.forEach((c, i) => visit(c, node, root, depth + 1, depth === 0 && !set ? theme.palette[i % theme.palette.length] : own));
  };
  doc.roots.forEach((r) => visit(r, null, r, 0, theme.palette[0]));
  return out;
}
