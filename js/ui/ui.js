import { h, svg, $ } from './dom.js';
import { icon } from './icons.js';
import { thumbnail } from '../core/scene.js';

export function button(label, onClick, { icon: ic, kind = '', title, ...rest } = {}) {
  return h('button', { type: 'button', class: `btn ${kind}`, title, onclick: onClick, ...rest }, ic && icon(ic), label && h('span', null, label));
}
export const iconButton = (ic, label, onClick, rest = {}) =>
  h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: onClick, ...rest }, icon(ic));

// ---------- toasts ----------
/** Short message. action = { label, run }. */
export function toast(message, { action, ms = 6000, kind = '' } = {}) {
  const host = $('#toasts');
  while (host.children.length > 2) host.firstChild.remove();
  const el = h('div', { class: `toast ${kind}` }, h('span', null, message),
    action && h('button', { type: 'button', class: 'toast-action', onclick: () => { el.remove(); action.run(); } }, action.label), iconButton('close', 'Dismiss', () => el.remove()));
  host.append(el);
  let t = setTimeout(() => el.remove(), ms);
  el.addEventListener('pointerenter', () => clearTimeout(t));
  el.addEventListener('pointerleave', () => { t = setTimeout(() => el.remove(), 2500); });
  return el;
}
export const oops = (e) => { console.error(e); toast(e?.message || 'Something went wrong.', { kind: 'error', ms: 9000 }); };

// ---------- dialogs ----------
/**
 * Modal. body is a node or (close) => node. actions: [{ label, value, kind, get }].
 * Resolves with the chosen value, or null when dismissed.
 */
export function dialog({ title, body, actions = [], wide = false, className = '' }) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    let result = null;
    const close = (v = null) => { result = v; d.close(); };
    const content = typeof body === 'function' ? body(close) : body;
    const primary = actions.find((a) => a.kind === 'primary' || a.kind === 'danger');
    const pick = (a) => {
      const v = a.get ? a.get() : a.value;
      if (v !== undefined) close(v);
    };
    const d = h('dialog', { class: `dialog ${wide ? 'wide' : ''} ${className}`, 'aria-label': title },
      h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); if (primary) pick(primary); } },
        h('header', null, h('h2', null, title), iconButton('close', 'Close', () => close())),
        h('div', { class: 'dialog-body' }, content),
        actions.length > 0 && h('footer', null, actions.map((a) => h('button', { type: a === primary ? 'submit' : 'button', class: `btn ${a.kind || ''}`, onclick: a === primary ? null : () => pick(a) }, a.label)))));
    d.addEventListener('close', () => { d.remove(); if (before?.isConnected) before.focus({ preventScroll: true }); resolve(result); });
    d.addEventListener('pointerdown', (e) => { if (e.target === d) close(); });
    d.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(d);
    d.showModal();
    (d.querySelector('[autofocus]') || d.querySelector('.dialog-body input, .dialog-body textarea, .dialog-body button') || d.querySelector('footer .btn:last-child'))?.focus();
  });
}
export const confirm = (title, text, label, kind = 'danger') =>
  dialog({ title, body: h('p', null, text), actions: [{ label: 'Cancel', value: null }, { label, value: true, kind }] });
export function ask(title, { label, value = '', action = 'Save', placeholder, hint } = {}) {
  const input = h('input', { type: 'text', value, placeholder, maxlength: 300, autofocus: true, 'aria-label': label || title });
  const p = dialog({ title, body: h('div', { class: 'stack' }, label && h('label', null, label), input, hint && h('p', { class: 'muted' }, hint)), actions: [{ label: 'Cancel', value: null }, { label: action, kind: 'primary', get: () => input.value.trim() }] });
  input.select();
  return p;
}

// ---------- menus ----------
/** items: { label, icon, keys, run, danger, checked, disabled } | '-' | { heading }. anchor: element or {x, y}. */
export function menu(anchor, items, { label = 'Menu' } = {}) {
  $('.menu')?.remove();
  const before = document.activeElement;
  const close = (refocus = true) => {
    m.remove();
    removeEventListener('pointerdown', outside, true);
    if (refocus && before?.isConnected) before.focus({ preventScroll: true });
  };
  const outside = (e) => { if (!m.contains(e.target)) close(false); };
  const m = h('div', { class: 'menu', role: 'menu', 'aria-label': label }, items.filter(Boolean).map((i) => (i === '-' ? h('hr') : i.heading ? h('div', { class: 'menu-heading' }, i.heading)
    : h('button', { type: 'button', role: i.checked == null ? 'menuitem' : 'menuitemradio', 'aria-checked': i.checked == null ? null : String(i.checked), class: i.danger ? 'danger' : '', disabled: i.disabled, onclick: () => { close(); i.run(); } },
      i.checked != null ? h('span', { class: 'tick' }, i.checked && icon('check', 16)) : i.icon && icon(i.icon), h('span', { class: 'grow' }, i.label), i.keys && h('kbd', null, i.keys)))));
  m.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const b = [...m.querySelectorAll('button:not(:disabled)')], i = b.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); b[(i + 1) % b.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); b[(i - 1 + b.length) % b.length].focus(); }
  });
  document.body.append(m);
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, bottom: anchor.y, top: anchor.y };
  const x = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8));
  const y = r.bottom + 4 + m.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4;
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  m.querySelector('button:not(:disabled)')?.focus();
  setTimeout(() => addEventListener('pointerdown', outside, true));
  return m;
}

// ---------- fields ----------
export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', null, label), control, hint && h('small', null, hint));
export const select = (options, value, onChange, rest = {}) =>
  h('select', { onchange: (e) => onChange(e.target.value), ...rest }, Object.entries(options).map(([v, name]) => h('option', { value: v, selected: v === String(value) }, typeof name === 'string' ? name : name.name)));
export const toggle = (label, checked, onChange) =>
  h('label', { class: 'check' }, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), h('span', null, label));
export function slider(value, min, max, step, onInput, unit = '', label = '') {
  const out = h('output', null, `${value}${unit}`);
  const at = (v) => `${((v - min) / (max - min)) * 100}%`;
  return h('span', { class: 'slider' }, h('input', { type: 'range', min, max, step, value, 'aria-label': label, style: { '--p': at(value) }, oninput: (e) => { e.target.style.setProperty('--p', at(e.target.value)); out.textContent = e.target.value + unit; onInput(Number(e.target.value), false); }, onchange: (e) => onInput(Number(e.target.value), true) }), out);
}
/** Colour well with optional word choices such as { branch: 'Branch', none: 'None' }. */
export function color(value, onChange, words = {}, label = 'Color') {
  const isWord = Object.hasOwn(words, value);
  return h('span', { class: 'color' },
    h('input', { type: 'color', value: isWord || !value ? '#888888' : value, class: isWord || !value ? 'off' : '', 'aria-label': label, oninput: (e) => { e.target.classList.remove('off'); onChange(e.target.value, false); }, onchange: (e) => onChange(e.target.value, true) }),
    Object.keys(words).length > 0 && h('span', { class: 'choices' }, Object.entries(words).map(([w, name]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(value === w), onclick: () => onChange(w, true) }, name))));
}
/** Map or theme miniature. */
export function thumb(doc) {
  let t;
  try { t = thumbnail(doc); } catch (e) { console.error(e); return h('div', { class: 'thumb' }); }
  const th = t.theme;
  return h('div', { class: 'thumb', style: { background: th.background2 ? `linear-gradient(135deg, ${th.background}, ${th.background2})` : th.background } },
    svg('svg', { viewBox: t.viewBox, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' }, t.shapes.map((s) => svg('path', s))));
}
