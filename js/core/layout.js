// Positions every visible node. Pure: sizes come in, rectangles come out.
// A "block" is a laid-out branch: { items, box }. items[0] is always the branch's own node.
const GAP_X = 54, GAP_V = 58, PAD = 12, TITLE = 22, SUMMARY = 24, BONE = 0.35;

const kidsOf = (n) => (n.collapsed ? [] : n.children);
export const textWidth = (s, size = 14) => [...s].length * size * 0.56;
export const summaryText = (s) => ([...s].length > 44 ? [...s].slice(0, 43).join('') + '…' : s || 'Summary');

function bounds(items) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const i of items) {
    b.x0 = Math.min(b.x0, i.x); b.y0 = Math.min(b.y0, i.y);
    b.x1 = Math.max(b.x1, i.x + i.w); b.y1 = Math.max(b.y1, i.y + i.h);
  }
  return b;
}
function shift(b, dx, dy) {
  for (const i of b.items) {
    i.x += dx; i.y += dy;
    if (i.bone) i.bone = { x: i.bone.x + dx, y: i.bone.y + dy };
  }
  b.box.x0 += dx; b.box.x1 += dx; b.box.y0 += dy; b.box.y1 += dy;
  return b;
}
const merge = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

/** Wrap a branch with its group outline and summary bracket, reserving the room they need. */
function finish(node, items, kids, dir) {
  let box = kids.reduce((b, k) => merge(b, k.box), bounds(items));
  const all = [...items, ...kids.flatMap((k) => k.items)];
  if (node.group) {
    const title = node.group.title;
    box = { x0: box.x0 - PAD, y0: box.y0 - PAD - (title ? TITLE : 0), x1: Math.max(box.x1 + PAD, box.x0 + (title ? textWidth(title, 13) + PAD : 0)), y1: box.y1 + PAD };
    all.push({ deco: 'group', of: node.id, title, x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 });
  }
  if (node.summary != null) {
    const w = textWidth(summaryText(node.summary), 14);
    all.push({ deco: 'summary', of: node.id, text: summaryText(node.summary), dir, x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 });
    if (dir === 'down') {
      const mid = (box.x0 + box.x1) / 2;
      box = merge(box, { x0: mid - w / 2, x1: mid + w / 2, y0: box.y0, y1: box.y1 + SUMMARY + 22 });
    } else {
      const mid = (box.y0 + box.y1) / 2;
      box = merge(box, { x0: box.x0, x1: box.x1 + SUMMARY + w + 8, y0: mid - 12, y1: mid + 12 });
    }
  }
  return { items: all, box };
}

/** Stack blocks along one axis, then centre them so the first and last nodes sit evenly around zero. */
function stack(blocks, axis, gap) {
  const [p, s, lo, hi] = axis === 'y' ? ['y', 'h', 'y0', 'y1'] : ['x', 'w', 'x0', 'x1'];
  let at = 0;
  for (const b of blocks) {
    const d = at - b.box[lo];
    shift(b, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
    at = b.box[hi] + gap;
  }
  if (!blocks.length) return;
  const mid = (b) => b.items[0][p] + b.items[0][s] / 2;
  const c = (mid(blocks[0]) + mid(blocks.at(-1))) / 2;
  for (const b of blocks) shift(b, axis === 'x' ? -c : 0, axis === 'y' ? -c : 0);
}

export function layoutTree(root, type, size, isRoot = true) {
  const rect = (n, mode, x = 0, y = 0) => ({ id: n.id, mode, x, y, ...size(n.id) });

  const sideways = (n, kids, depth, mode) => {
    const r = rect(n, mode);
    r.y = -r.h / 2;
    const blocks = kids.map((c) => sideways(c, kidsOf(c), depth + 1, 'right'));
    stack(blocks, 'y', depth === 0 ? 24 : 12);
    const inset = Math.max(0, ...blocks.map((b) => -b.box.x0));
    blocks.forEach((b) => shift(b, r.w + GAP_X + inset, 0));
    return finish(n, [r], blocks, 'right');
  };
  const downward = (n, mode) => {
    const r = rect(n, mode);
    r.x = -r.w / 2;
    const blocks = kidsOf(n).map((c) => downward(c, 'down'));
    stack(blocks, 'x', 24);
    const inset = Math.max(0, ...blocks.map((b) => -b.box.y0));
    blocks.forEach((b) => shift(b, 0, r.h + GAP_V + inset));
    return finish(n, [r], blocks, 'down');
  };
  const hanging = (n, mode) => {
    const r = rect(n, mode);
    let y = r.h + 10;
    const blocks = kidsOf(n).map((c) => {
      const b = hanging(c, 'hang');
      shift(b, 28 + Math.max(0, -b.box.x0 - 8), y - b.box.y0);
      y = b.box.y1 + 10;
      return b;
    });
    return finish(n, [r], blocks, 'right');
  };
  const fishbone = (n) => {
    const r = rect(n, 'root');
    r.x = -r.w / 2; r.y = -r.h / 2;
    const items = [r], kids = kidsOf(n);
    let cursor = r.x - 30;
    for (let i = 0; i < kids.length; i += 2) {
      const pair = kids.slice(i, i + 2).map((kid, k) => {
        const dir = k === 0 ? -1 : 1; // above, below
        const rows = [];
        const flat = (m, ind) => kidsOf(m).forEach((c) => { rows.push({ c, ind, ...size(c.id) }); flat(c, ind + 1); });
        flat(kid, 0);
        const height = rows.reduce((s, q) => s + q.h + 8, 0), reach = 26 + height + 12;
        const boneX = (y) => -Math.abs(y) * BONE;
        const label = rect(kid, 'bone');
        label.x = boneX(reach) - label.w / 2;
        label.y = dir < 0 ? -reach - label.h : reach;
        label.bone = { x: 0, y: 0 };
        const out = [label];
        let y = dir < 0 ? -reach + 12 : 26;
        for (const q of rows) {
          const edge = Math.max(boneX(y), boneX(y + q.h));
          out.push({ id: q.c.id, mode: q.ind ? 'hang' : 'rib', x: edge + 24 + q.ind * 26, y, w: q.w, h: q.h, bone: { x: boneX(y + q.h / 2), y: y + q.h / 2 } });
          y += q.h + 8;
        }
        return { items: out, box: bounds(out) };
      });
      const right = Math.max(0, ...pair.map((b) => b.box.x1));
      pair.forEach((b) => { shift(b, cursor - right, 0); items.push(...b.items); });
      cursor = Math.min(...pair.map((b) => b.box.x0)) - 34;
    }
    if (kids.length) items.push({ spine: n.id, x: cursor, y: 0, w: r.x - cursor, h: 0 });
    const at = new Map(items.map((i) => [i.id, i]));
    const decorate = (m) => {
      const inner = kidsOf(m).flatMap(decorate), mine = [at.get(m.id), ...inner];
      if (m.group || m.summary != null) items.push(...finish(m, mine, [], 'right').items.filter((i) => i.deco));
      return mine;
    };
    decorate(n);
    return { items, box: bounds(items) };
  };

  let b;
  if (type === 'fishbone' && isRoot) b = fishbone(root);
  else if (type === 'down') b = downward(root, 'root');
  else if (type === 'org' && isRoot) {
    const r = rect(root, 'root');
    r.x = -r.w / 2;
    const blocks = kidsOf(root).map((c) => hanging(c, 'down'));
    stack(blocks, 'x', 30);
    blocks.forEach((k) => shift(k, 0, r.h + GAP_V - Math.min(0, k.box.y0)));
    b = finish(root, [r], blocks, 'down');
  } else if (type === 'org' || type === 'fishbone') b = hanging(root, 'root');
  else if (type === 'balanced' && isRoot) {
    const kids = kidsOf(root);
    const deco = { ...root, group: null, summary: null };
    const R = sideways(deco, kids.filter((c) => c.side !== 'left'), 0, 'root');
    const lhs = sideways(deco, kids.filter((c) => c.side === 'left'), 0, 'root');
    const w = R.items[0].w;
    const items = lhs.items.slice(1).map((i) => ({ ...i, x: w - i.x - i.w, mode: i.mode === 'right' ? 'left' : i.mode, dir: i.dir === 'right' ? 'left' : i.dir }));
    b = finish(root, [...R.items, ...items], [], 'right');
  } else b = sideways(root, kidsOf(root), 0, 'root');

  const r = b.items[0];
  return shift(b, -(r.x + r.w / 2), -(r.y + r.h / 2));
}

/**
 * Lay out the whole document.
 * size(id) -> { w, h }. opts.focusId shows one branch on its own.
 * Returns { nodes: Map id -> rect, decos, spines, bounds }.
 */
export function layoutDoc(doc, size, { focus = null } = {}) {
  const trees = [];
  const roots = focus ? [focus] : doc.roots;
  roots.forEach((root, i) => {
    const t = layoutTree(root, doc.layout, size, !focus || doc.roots.includes(root));
    const below = trees.length ? Math.max(...trees.map((o) => o.box.y1)) + 70 : 0;
    const pos = focus ? { x: 0, y: 0 } : root.pos || (i === 0 ? { x: 0, y: 0 } : { x: 0, y: below - t.box.y0 });
    shift(t, pos.x, pos.y);
    // Separate trees never overlap: a later one slides down until it is clear.
    const placed = trees.flatMap((o) => o.items).filter((o) => o.id || o.deco);
    for (let guard = 0; guard < 200; guard++) {
      let push = 0;
      for (const a of t.items) {
        if (!a.id && !a.deco) continue;
        for (const o of placed) {
          if (a.x < o.x + o.w + 16 && o.x < a.x + a.w + 16 && a.y < o.y + o.h + 16 && o.y < a.y + a.h + 16) push = Math.max(push, o.y + o.h + 17 - a.y);
        }
      }
      if (!push) break;
      shift(t, 0, push);
    }
    trees.push(t);
  });
  const items = trees.flatMap((t) => t.items);
  return {
    nodes: new Map(items.filter((i) => i.id).map((i) => [i.id, i])),
    decos: items.filter((i) => i.deco), spines: items.filter((i) => i.spine),
    bounds: trees.reduce((b, t) => merge(b, t.box), trees[0].box),
  };
}
