// Colour helpers. Every colour in a document is a #rrggbb string.
export const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const hex = (v) => '#' + v.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('');

/** Mix a into b. t = 0 gives a, t = 1 gives b. */
export function mix(a, b, t) {
  const x = rgb(a), y = rgb(b);
  return hex(x.map((n, i) => n + (y[i] - n) * t));
}
export function luminance(c) {
  const [r, g, b] = rgb(c).map((n) => {
    n /= 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Dark ink or white, whichever reads better on bg. */
export function readable(bg) {
  const white = contrast('#ffffff', bg), ink = contrast('#14181f', bg);
  if (Math.max(white, ink) >= 4.5) return white >= ink ? '#ffffff' : '#14181f';
  return white >= 4.5 ? '#ffffff' : '#000000';
}
/** Nudge a colour toward black or white until it reaches the ratio on every background given. */
export function ensureContrast(color, bgs, ratio = 4.5) {
  const list = [].concat(bgs);
  const ok = (c) => list.every((b) => contrast(c, b) >= ratio);
  if (ok(color)) return color;
  const target = readable(list[0]);
  for (let t = 0.1; t < 1; t += 0.1) {
    const c = mix(color, target, t);
    if (ok(c)) return c;
  }
  return target;
}
