// Turns key presses into commands, with presets and personal bindings.
import { COMMANDS, PRESETS, byId } from './commands.js';

const STORE = 'mindmap.keys';
/** Combinations browsers keep for themselves; binding them would silently fail. */
export const RESERVED = ['Mod+N', 'Mod+T', 'Mod+W', 'Mod+Shift+N', 'Mod+Shift+T', 'Mod+Shift+W', 'Mod+Tab'];

/** Canonical name of a key press, such as "Mod+Shift+Z", "?" or "Space". null for bare modifiers. */
export function comboOf(e) {
  let { key } = e;
  if (!key || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Process', 'Unidentified'].includes(key)) return null;
  let mod = e.ctrlKey || e.metaKey, alt = e.altKey, { shiftKey: shift } = e;
  const letter = e.code?.match(/^Key([A-Z])$/)?.[1];
  if (key === ' ' || e.code === 'Space') key = 'Space';
  else if (letter && (alt || !/^[a-z]$/i.test(key))) key = letter; // Mac Alt characters and non-Latin layouts
  else if (key.length === 1) {
    if (/[a-z]/i.test(key)) key = key.toUpperCase();
    else {
      shift = false; // the symbol already says it
      if (mod && alt) mod = alt = false; // AltGr on European layouts
    }
  }
  return `${mod ? 'Mod+' : ''}${alt ? 'Alt+' : ''}${shift ? 'Shift+' : ''}${key}`;
}
const normal = (c) => {
  if (c === 'Mod++') return c;
  const p = c.split('+'), k = p.pop();
  return ['Mod', 'Alt', 'Shift'].filter((m) => p.includes(m)).map((m) => `${m}+`).join('') + k;
};
/** "Mod+Shift+Z" to "Ctrl+Shift+Z" or "⇧⌘Z". */
export function pretty(combo, mac = false) {
  if (!combo) return '';
  const names = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Delete: 'Del' };
  const parts = combo === 'Mod++' ? ['Mod', '+'] : combo.split('+'), k = parts.pop();
  if (mac) return parts.map((m) => ({ Mod: '⌘', Alt: '⌥', Shift: '⇧' })[m]).join('') + (names[k] || k);
  return [...parts.map((m) => (m === 'Mod' ? 'Ctrl' : m)), names[k] || k].join('+');
}
/** Effective keys per command: table, then preset, then personal changes. */
export function resolveKeys({ preset = 'mindmup', custom = {}, letters = true } = {}) {
  const out = {};
  for (const c of COMMANDS) {
    let keys = (custom[c.id] || PRESETS[preset]?.keys[c.id] || c.keys).map(normal).filter((k) => !RESERVED.includes(k));
    if (!letters) keys = keys.filter((k) => !/^(Shift\+)?[A-Z0-9/=.[{]$/.test(k));
    out[c.id] = keys;
  }
  return out;
}

export class Shortcuts {
  constructor(storage = localStorage) {
    this.storage = storage;
    try { this.settings = { preset: 'mindmup', custom: {}, letters: true, ...JSON.parse(storage.getItem(STORE)) }; } catch { this.settings = { preset: 'mindmup', custom: {}, letters: true }; }
    if (!PRESETS[this.settings.preset]) this.settings.preset = 'mindmup';
    this.#build();
  }
  #build() {
    this.keys = resolveKeys(this.settings);
    this.map = new Map();
    for (const c of COMMANDS) for (const k of this.keys[c.id]) if (!this.map.has(k)) this.map.set(k, c);
  }
  update(patch) {
    Object.assign(this.settings, patch);
    try { this.storage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* private mode */ }
    this.#build();
  }
  /** Bind a combo to a command, taking it away from whichever command had it. Returns that command. */
  bind(id, combo) {
    const old = this.map.get(combo), custom = { ...this.settings.custom };
    if (old && old.id !== id) custom[old.id] = this.keys[old.id].filter((k) => k !== combo);
    custom[id] = combo ? [combo] : [];
    this.update({ custom });
    return old && old.id !== id ? old : null;
  }
  first(id) { return this.keys[id]?.[0]; }
  /** vertical: in top-down layouts Tab and Enter trade places, as in MindMup. */
  find(e, vertical = false) {
    const combo = comboOf(e);
    if (!combo) return null;
    const cmd = this.map.get(combo);
    if (vertical && cmd?.id === 'child' && combo === 'Tab') return { cmd: byId.sibling, combo };
    if (vertical && cmd?.id === 'sibling' && combo === 'Enter') return { cmd: byId.child, combo };
    return cmd && { cmd, combo };
  }
}
