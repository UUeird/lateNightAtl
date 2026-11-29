/**
 * Where a place's name goes around its dot, as the offset of the name's center from the
 * dot's. At rest a name keeps clear of its dot; on its way to another spot it goes straight
 * there, over the dot if need be.
 */
export interface Rect { left: number; top: number; right: number; bottom: number }
export interface Size { w: number; h: number }
export interface XY { x: number; y: number }

/** From a dot's center to the nearest edge of its name, in px. */
export const GAP_X = 15;
export const GAP_Y = 12;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Places to rest, best first. */
export const HOMES = ['right', 'left', 'above', 'below', 'above-right', 'above-left', 'below-right', 'below-left'] as const;
export type Home = (typeof HOMES)[number];

/**
 * Where a name that rests at `home` should be now. The sides of `view` push one above or
 * below inward, as far as beside its dot, following a drag without jumping. One on the
 * left or right stays put: it has to find another home when it no longer fits.
 */
export function offsetFor(home: Home, b: Size, dot: XY, view: Rect): XY {
  const a = b.w / 2 + GAP_X;
  const v = b.h / 2 + GAP_Y;
  const [side, way] = home.split('-');
  if (side === 'right') return { x: a, y: 0 };
  if (side === 'left') return { x: -a, y: 0 };
  const at = way === 'right' ? b.w / 2 : way === 'left' ? -b.w / 2 : 0;
  const x = clamp(clamp(at, view.left - dot.x + b.w / 2, view.right - dot.x - b.w / 2), -a, a);
  return { x, y: side === 'above' ? -v : v };
}

export const minus = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });
export const plus = (p: XY, q: XY): XY => ({ x: p.x + q.x, y: p.y + q.y });
export const length = (p: XY) => Math.hypot(p.x, p.y);

/** `homes` by how far each is from `from`, nearest first; the better one on a tie. */
export const nearest = (homes: readonly Home[], from: XY, b: Size, dot: XY, view: Rect): Home[] =>
  homes
    .map((home) => ({ home, d: length(minus(offsetFor(home, b, dot, view), from)) }))
    .sort((p, q) => p.d - q.d)
    .map((o) => o.home);

export function boxAt(b: Size, dot: XY, offset: XY): Rect {
  const { x, y } = plus(dot, offset);
  return { left: x - b.w / 2, right: x + b.w / 2, top: y - b.h / 2, bottom: y + b.h / 2 };
}

export const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;

/** A little slack, so a name pushed along the edge isn't lost to rounding. */
export const inside = (a: Rect, b: Rect, slack = 0.5) =>
  a.left >= b.left - slack && a.right <= b.right + slack && a.top >= b.top - slack && a.bottom <= b.bottom + slack;
