/**
 * Where a place's name goes around its dot. The name's center runs on a rectangular track
 * around the dot, just clear of it. A position on the track is a distance along it, `s`:
 * 0 is the middle of the right side, growing upward, over the top, to the left and round.
 */
export interface Rect { left: number; top: number; right: number; bottom: number }
export interface Size { w: number; h: number }
export interface XY { x: number; y: number }

/** From a dot's center to the nearest edge of its name, in px. */
export const GAP_X = 15;
export const GAP_Y = 12;
/** A name pushed by the screen's edge has gone all the way round once its dot is this
    close to that edge, in px. */
const ROUND_BY = 30;

const half = (b: Size) => ({ a: b.w / 2 + GAP_X, v: b.h / 2 + GAP_Y });
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** The track's whole length. */
export const trackLength = (b: Size) => 4 * (half(b).a + half(b).v);

/** The name's center at `s`, relative to its dot. */
export function pointAt(b: Size, s: number): XY {
  const { a, v } = half(b);
  const len = 4 * (a + v);
  let t = ((s % len) + len) % len;
  if (t <= v) return { x: a, y: -t };
  if ((t -= v) <= 2 * a) return { x: a - t, y: -v };
  if ((t -= 2 * a) <= 2 * v) return { x: -a, y: t - v };
  if ((t -= 2 * v) <= 2 * a) return { x: t - a, y: v };
  return { x: a, y: v - (t - 2 * a) };
}

/** The shortest way round from one position to another: a signed distance. */
export function around(b: Size, from: number, to: number) {
  const len = trackLength(b);
  const d = (((to - from) % len) + len) % len;
  return d > len / 2 ? d - len : d;
}

/** Places to rest, best first. Left and right come twice: which way they go round when pushed. */
export const HOMES = ['right-up', 'right-down', 'left-up', 'left-down', 'above', 'below', 'above-right', 'above-left', 'below-right', 'below-left'] as const;
export type Home = (typeof HOMES)[number];

/**
 * Where a name that rests at `home` should be now. The edges of `view` push it round its
 * dot: as the dot nears the edge, a name on that side climbs over (or under) to the other
 * side, and one above or below shifts inward. It's continuous in the dot's position, so it
 * follows a drag without jumping.
 */
export function positionFor(home: Home, b: Size, dot: XY, view: Rect): number {
  const { a, v } = half(b);
  const len = 4 * (a + v);
  const [side, way] = home.split('-');
  if (side === 'right' || side === 'left') {
    const fromEdge = side === 'right' ? view.right - dot.x : dot.x - view.left;
    const starts = GAP_X + b.w + v; // the edge is about to reach the name
    const pushed = clamp((starts - fromEdge) / (starts - ROUND_BY), 0, 1) * (len / 2);
    const dir = (way === 'up' ? 1 : -1) * (side === 'right' ? 1 : -1);
    return (side === 'right' ? 0 : len / 2) + dir * pushed;
  }
  const at = way === 'right' ? b.w / 2 : way === 'left' ? -b.w / 2 : 0;
  const x = clamp(clamp(at, view.left - dot.x + b.w / 2, view.right - dot.x - b.w / 2), -a, a);
  return side === 'above' ? v + a - x : len - (v + a - x);
}

export function boxAt(b: Size, dot: XY, s: number): Rect {
  const p = pointAt(b, s);
  const x = dot.x + p.x;
  const y = dot.y + p.y;
  return { left: x - b.w / 2, right: x + b.w / 2, top: y - b.h / 2, bottom: y + b.h / 2 };
}

export const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;

/** A little slack, so a name pushed along the edge isn't lost to rounding. */
export const inside = (a: Rect, b: Rect, slack = 0.5) =>
  a.left >= b.left - slack && a.right <= b.right + slack && a.top >= b.top - slack && a.bottom <= b.bottom + slack;
