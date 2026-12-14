import { svg } from './dom.js';

// 24px line icons. One path string each; "|" separates subpaths.
const P = {
  back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', more: 'M6 12h.01M12 12h.01M18 12h.01', chevron: 'M7 10l5 5 5-5',
  child: 'M3 9h7v6H3zM10 12h5M18 9v6M15 12h6', sibling: 'M4 4h12v6H4zM10 14v6M7 17h6',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-3', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h3',
  style: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2.2-.6-1.4.2-2.8 1.8-2.8H18a3 3 0 003-3c0-5.500-4-10-9-10zM7.500 11h.01M10.500 7.500h.01M15 8h.01',
  present: 'M4 4h16v11H4zM12 15v5M8.500 20h7M10.500 7.500v4l3.500-2z', export: 'M12 4v11M7.500 10.500L12 15l4.500-4.500M5 20h14', import: 'M12 15V4M7.500 8.500L12 4l4.500 4.500M5 20h14',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.500 9.500a2.500 2.500 0 115 0c0 1.700-2.500 2-2.500 3.700M12 16.500h.01', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l4.500 4.500',
  note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.500 8.500h7M8.500 12h4', link: 'M10 14a4 4 0 005.700 0l3-3A4 4 0 0013 5.300l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1',
  image: 'M4 5h16v14H4zM4 16l4.500-4.500L13 16l2.500-2.500L20 18M15.500 9h.01', clip: 'M19 11l-7.500 7.500a4.500 4.500 0 01-6.400-6.400L13 4.200a3 3 0 014.300 4.300l-7.700 7.700a1.500 1.500 0 01-2.200-2.200L14 7.500',
  tag: 'M4 4h8l8.500 8.500-8 8L4 12zM8 8h.01', progress: 'M4 5h5v5H4zM5.500 16.500l1.500 1.500 2.500-3M13 7.500h7M13 16.500h7', sticker: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8.500 14.500c1.800 2.300 5.200 2.300 7 0M9 10h.01M15 10h.01',
  connector: 'M5 8a2 2 0 100-4 2 2 0 000 4zM6.500 7.500C12 9 8 16 17 18M14 14.500l3.500 3.500-4 2.500', group: 'M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M9 9h6v6H9z',
  summary: 'M6 4c5 0 3 8 7 8-4 0-2 8-7 8M16 12h5', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', edit: 'M5 19l1-4L16.500 4.500l3 3L9 18zM14.500 6.500l3 3',
  cloud: 'M7 18a4 4 0 01-.5-8A6 6 0 0118 9.500a4.300 4.300 0 01-.5 8.500z', 'cloud-off': 'M7 18a4 4 0 01-.5-8M9.500 6A6 6 0 0118 9.500a4.300 4.300 0 012 7M4 4l16 16M7 18h9', device: 'M4 5h16v11H4zM2 19h20',
  zoomin: 'M12 6v12M6 12h12', zoomout: 'M6 12h12', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', outline: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  layout: 'M9 4h6v5H9zM3 15h6v5H3zM15 15h6v5h-6zM12 9v3M6 15v-3h12v3', bookmark: 'M7 4h10v16l-5-4-5 4z', focus: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 3v3M12 18v3M3 12h3M18 12h3',
  history: 'M4.500 8A8.500 8.500 0 1112 20.500 8.500 8.500 0 013.600 13M4 4v4.500h4.500M12 8v4.500l3 2', measure: 'M17 5H7l6 7-6 7h10', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  bold: 'M7 5h6a3.500 3.500 0 010 7H7zM7 12h7a3.500 3.500 0 010 7H7z', italic: 'M10 5h7M7 19h7M14 5l-4 14', template: 'M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z', rules: 'M4 5h16l-6 7.500V19l-4 2v-8.500z',
  google: 'M20.500 12.200H12M20.500 12.200A8.500 8.500 0 1117.800 5.800', fold: 'M6 12h12', color: 'M12 4s6 6.500 6 10.500a6 6 0 01-12 0C6 10.500 12 4 12 4z', split: 'M5 12h6M11 12l7-7M11 12l7 7M13.500 5H18v4.500M13.500 19H18v-4.500',
  contrast: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 3v18M12 8h7M12 12.500h9M12 17h6.500', keyboard: 'M3 6h18v12H3zM6.500 10h.01M10 10h.01M14 10h.01M17.500 10h.01M8 14h8', menu: 'M4 7h16M4 12h16M4 17h16', root: 'M12 20a8 8 0 100-16 8 8 0 000 16zM12 9v6M9 12h6',
};
export function icon(name, size = 17) {
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'icon', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? 2.8 : 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    svg('path', { d: P[name] || P.more }));
}

/** Task state as a small ring: empty, partly filled, or checked. */
export function ring(p, size = 15) {
  const a = (Math.min(99.9, p) / 100) * 2 * Math.PI, x = 8 + 4 * Math.sin(a), y = 8 - 4 * Math.cos(a);
  return svg('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    svg('circle', { cx: 8, cy: 8, r: 6.5, 'stroke-opacity': p >= 100 ? 1 : 0.6 }),
    p >= 100 ? svg('path', { d: 'M5.200 8.200l2 2 3.700-4.200' }) : p > 0 ? svg('path', { d: `M8 8V4A4 4 0 ${p > 50 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`, fill: 'currentColor', stroke: 'none' }) : null);
}

export const STICKERS = {
  Status: ['✅', '⏳', '🚧', '❌', '❓', '❗', '⚠️', '🔥', '⭐', '🚩', '📌', '🔒'],
  Priority: ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫'],
  Ideas: ['💡', '🎯', '🚀', '⚡', '🔍', '🧠', '🧩', '🎨', '🔧', '⚙️', '🧪', '🔗'],
  Work: ['📅', '⏰', '📈', '📉', '💰', '📦', '📝', '📎', '📣', '💬', '📞', '🏁'],
  People: ['🙂', '🎉', '👍', '👎', '❤️', '👀', '🙋', '👥', '🤝', '👑', '🏆', '🌱'],
};
