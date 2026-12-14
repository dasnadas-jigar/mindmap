import { progressOf } from './model.js';

export const RULE_FIELDS = {
  status: 'Status is', tag: 'Has tag', text: 'Text contains', level: 'Level is', sticker: 'Has sticker',
};
export const STATUS = { todo: 'To do', doing: 'Doing', done: 'Done' };
export const statusOf = (p) => (p == null ? null : p >= 100 ? 'done' : p > 0 ? 'doing' : 'todo');

export function matches(rule, node, depth) {
  const v = String(rule.value ?? '').trim().toLowerCase();
  if (!v) return false;
  switch (rule.field) {
    case 'status': return statusOf(progressOf(node)) === v;
    case 'tag': return node.tags.some((t) => t.toLowerCase() === v);
    case 'text': return node.text.toLowerCase().includes(v);
    case 'level': return String(depth) === v;
    case 'sticker': return node.icons.includes(rule.value);
    default: return false;
  }
}
/** Later rules win over earlier ones. */
export function ruleStyle(rules, node, depth) {
  const out = {};
  for (const r of rules) if (matches(r, node, depth)) Object.assign(out, r.style);
  return out;
}
