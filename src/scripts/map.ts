import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre draws tiles in a background worker shipped as its own file; serve it with the site.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { MAP_STYLE_URL, type LngLat } from '../lib/geo';
import { partialLine } from '../lib/route';
import { HOMES, boxAt, inside, length, minus, nearest, offsetFor, overlaps, plus, type Home, type Rect, type Size, type XY } from '../lib/labels';

export type { LngLat };

maplibregl.setWorkerUrl(workerUrl);


export const ATL: LngLat = [-84.38, 33.76];

/**
 * Vector map drawn in the browser (smooth zoom, sharp labels). OpenFreeMap serves the
 * style and tiles for free with no key; restyle() then tunes it to the site's palette.
 */
export const STYLE_URL = MAP_STYLE_URL;

export function createMap(container: HTMLElement | string, options: Partial<maplibregl.MapOptions> = {}) {
  const map = new maplibregl.Map({
    container,
    center: ATL,
    zoom: 11,
    maxZoom: 18,
    attributionControl: { compact: true },
    // A flat, north-up map: no tilting or rotating by accident.
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    ...options,
  });
  // Restyle while loading, so the stock colors never flash on screen.
  map.setStyle(STYLE_URL, { transformStyle: (_prev, next) => restyle(next) });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  // Start with the attribution folded into its (i) button rather than spread over the map.
  map.once('load', () => {
    const attrib = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    attrib?.classList.remove('maplibregl-compact-show');
    attrib?.removeAttribute('open');
  });
  return map;
}

/**
 * Site palette for OpenFreeMap's "dark" style, in the spirit of Apple's dark maps:
 * navy land, deep blue water, muted green parks, cool gray roads with brighter highways,
 * and soft, normally-capitalized labels. Keys are the style's layer ids; unknown ids are ignored.
 */
const PALETTE: Record<string, { paint?: Record<string, unknown>; layout?: Record<string, unknown> }> = {
  background: { paint: { 'background-color': '#1a1c2c' } },
  landuse_residential: { paint: { 'fill-color': '#1d1f31' } },
  landcover_wood: { paint: { 'fill-color': '#1a2a2a' } },
  landuse_park: { paint: { 'fill-color': '#1a2a2a' } },
  water: { paint: { 'fill-color': '#0f1730' } },
  waterway: { paint: { 'line-color': '#0f1730' } },
  water_name: { paint: { 'text-color': '#5f7bb0', 'text-halo-color': '#0f1730' } },
  building: { paint: { 'fill-color': '#24273b', 'fill-outline-color': '#2c2f46' } },
  'aeroway-area': { paint: { 'fill-color': '#202336' } },
  'aeroway-runway': { paint: { 'line-color': '#2e3149' } },
  'aeroway-runway-casing': { paint: { 'line-color': '#2e3149' } },
  'aeroway-taxiway': { paint: { 'line-color': '#2a2d43' } },
  road_area_pier: { paint: { 'fill-color': '#1a1c2c' } },
  road_pier: { paint: { 'line-color': '#1a1c2c' } },
  highway_path: { paint: { 'line-color': '#26293d' } },
  highway_minor: { paint: { 'line-color': '#2d3047' } },
  highway_major_casing: { paint: { 'line-color': '#1a1c2c' } },
  highway_major_inner: { paint: { 'line-color': '#3a3e5a' } },
  highway_major_subtle: { paint: { 'line-color': '#34384f' } },
  highway_motorway_casing: { paint: { 'line-color': '#1a1c2c' } },
  highway_motorway_inner: { paint: { 'line-color': '#55597a' } },
  highway_motorway_subtle: { paint: { 'line-color': '#45496a' } },
  railway: { paint: { 'line-color': '#2a2d42' } },
  railway_dashline: { paint: { 'line-color': '#1a1c2c' } },
  railway_minor: { paint: { 'line-color': '#2a2d42' } },
  railway_minor_dashline: { paint: { 'line-color': '#1a1c2c' } },
  railway_transit: { paint: { 'line-color': '#2a2d42' } },
  railway_transit_dashline: { paint: { 'line-color': '#1a1c2c' } },
  boundary_state: { paint: { 'line-color': '#3a3d58' } },
  highway_name_other: {
    paint: { 'text-color': '#8a8ca6', 'text-halo-color': '#1a1c2c', 'text-halo-width': 1.5 },
    layout: { 'text-transform': 'none', 'text-letter-spacing': 0 },
  },
  highway_name_motorway: { paint: { 'text-color': '#a3a5bd' } },
};
const PLACE_LABEL = {
  paint: { 'text-color': '#c4c5d6', 'text-halo-color': '#14162a', 'text-halo-width': 1.5 },
  layout: { 'text-transform': 'none', 'text-letter-spacing': 0 },
};

function restyle(style: maplibregl.StyleSpecification): maplibregl.StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const change = layer.id.startsWith('place_') ? PLACE_LABEL : PALETTE[layer.id];
      if (!change) return layer;
      const l = layer as typeof layer & { paint?: object; layout?: object };
      return { ...l, paint: { ...l.paint, ...change.paint }, layout: { ...l.layout, ...change.layout } } as typeof layer;
    }),
  };
}

/**
 * Map dots are HTML elements, so they stay the same size while the map zooms.
 * The element is a 32px tap target; the visible dot is drawn inside it (.map-dot in CSS).
 */
export function dot(variant: 'place' | 'you', label?: string, clickable = false) {
  const el = document.createElement(clickable ? 'button' : 'div');
  el.className = `map-dot map-dot-${variant}`;
  if (el instanceof HTMLButtonElement) el.type = 'button';
  if (label) el.setAttribute('aria-label', label);
  return el;
}

/** Zoom level from which place names show beside their dots (the whole city in view).
    Dots too close to name are grouped into a count first (see CLUSTER_PX), and a name with
    no free room is left out, so a wide view stays readable. */
export const LABEL_ZOOM = 10;
/** Dots closer than this on screen, in px, are grouped into one count bubble: only dots
    that would overlap (a dot is 18px). Names find room on any side of their dot, and any
    that still don't fit are left out instead. */
export const CLUSTER_PX = 18;
/** Places closer than this, in metres, are in effect one spot (stalls in a food hall):
    zooming won't part them, so their bubble lists them instead. */
const SAME_SPOT_M = 25;
const LABELS = 'place-labels';
const DOTS = 'place-dot-space';
/** Room each dot reserves so no name is drawn over it, in px (the dot is 18px). */
const DOT_SPACE_PX = 22;
const OVERLAYS = 'place-overlay-space';
/** Clearance kept between a name and what's over the map (buttons, search), in px. */
const OVERLAY_PAD_PX = 4;
/** How far inside the visible map's edges names stay, in px. */
const EDGE_INSET_PX = 4;
/** A name fades out once its dot's center is this close to the visible map's edge, and back
    in once it's a little further inside (so one resting on the line doesn't flicker), in px. */
const FADE_OUT_PX = 12;
const FADE_IN_PX = 18;
const FADE_MS = 300; // as .map-name's transition in CSS
/** A name glides to a new spot by its dot over this long, the further the longer, in ms. */
const GLIDE_MIN_MS = 400;
const GLIDE_MAX_MS = 900;
const GLIDE_MS_PER_PX = 2.5;
/** The fastest the screen's edge moves a name directly, in px a second. A quick flick asks
    for more: the name falls behind and glides after it. */
const PUSH_SPEED = 450;
/** The most a glide advances in one go, so a slow frame doesn't make it jump. */
const MAX_STEP_MS = 32;
/** Clearance between names: to stay where it is, and (more, so it doesn't flicker) to move
    somewhere new or appear. */
const STAY_PAD_PX = 1;
const MOVE_PAD_PX = 5;
/** Space each dot and bubble keeps clear of names, from its center, in px. */
const DOT_CLEAR_PX = 10;
const BUBBLE_CLEAR_PX = 16;
/** How often, while moving, the map is told where names are, to keep its own clear. */
const RESERVE_MS = 150;

const ZERO: Readonly<XY> = { x: 0, y: 0 };

export interface LabelPoint {
  /** The place's id: what a click or hover on its name reports. */
  id: string;
  name: string;
  at: LngLat;
}

/**
 * Place names beside the dots, once zoomed in: HTML elements, like the dots, placed here
 * (see lib/labels.ts). A name rests on the first side of its dot that's free, keeping clear
 * of other names, dots and what floats over the map. When it no longer fits there (the
 * screen's edge reached it, say) it glides straight to the nearest free spot, across its dot
 * if that's the way; and if there's no room at all it fades out. Names already showing keep
 * their place over ones that aren't; otherwise earlier points win a contested spot, so pass them in list order.
 * The map's own labels keep off the names, dots and overlays: each is reserved as an
 * invisible box in the map (these update a moment late while it moves).
 */
export function placeLabels(
  map: maplibregl.Map,
  phone: MediaQueryList | undefined,
  on: {
    click: (id: string) => void;
    hover: (id: string | null) => void;
    /** The places now inside a count bubble, whose own dots should hide. */
    grouped: (ids: Set<string>) => void;
  },
) {
  let points: LabelPoint[] = [];
  /** A place kept out of any group (its popup is open). */
  let pinned: string | null = null;

  // Grouping: places whose dots sit within CLUSTER_PX of each other become one bubble
  // with their count, at their middle. Best-ranked places seed the groups. Recomputed as
  // the zoom changes; panning doesn't change distances on screen.
  type Group = { ids: string[]; at: LngLat; rank: number };
  let groups: Group[] = [];
  const makeGroups = (): Group[] => {
    const solo = (p: LabelPoint, i: number): Group => ({ ids: [p.id], at: p.at, rank: i });
    const px = points.map((p) => map.project(p.at));
    const taken = new Array(points.length).fill(false);
    const out: Group[] = [];
    points.forEach((p, i) => {
      if (taken[i]) return;
      taken[i] = true;
      const members = [i];
      if (p.id !== pinned) {
        for (let j = i + 1; j < points.length; j++) {
          if (taken[j] || points[j].id === pinned) continue;
          if (Math.hypot(px[i].x - px[j].x, px[i].y - px[j].y) < CLUSTER_PX) {
            taken[j] = true;
            members.push(j);
          }
        }
      }
      if (members.length === 1) return out.push(solo(p, i));
      const at: LngLat = [
        members.reduce((s, k) => s + points[k].at[0], 0) / members.length,
        members.reduce((s, k) => s + points[k].at[1], 0) / members.length,
      ];
      out.push({ ids: members.map((k) => points[k].id), at, rank: i });
    });
    return out;
  };

  // The bubbles: HTML markers like the dots. Clicking one zooms in to its places.
  const bubbles: maplibregl.Marker[] = [];
  const drawBubbles = () => {
    for (const b of bubbles) b.remove();
    bubbles.length = 0;
    const byId = new Map(points.map((p) => [p.id, p]));
    for (const g of groups) {
      if (g.ids.length < 2) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'map-cluster';
      el.textContent = String(g.ids.length);
      el.setAttribute('aria-label', `${g.ids.length} places here. Zoom in`);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const pts = g.ids.map((id) => byId.get(id)!.at);
        const bounds = pts.reduce((b, pt) => b.extend(pt), new maplibregl.LngLatBounds(pts[0], pts[0]));
        const sw = bounds.getSouthWest();
        if (sw.distanceTo(bounds.getNorthEast()) < SAME_SPOT_M) return listGroup(g);
        // Far enough in that they come apart.
        const zoom = map.cameraForBounds(bounds, { padding: 80 })?.zoom ?? map.getMaxZoom();
        map.easeTo({ center: bounds.getCenter(), zoom: Math.min(map.getMaxZoom(), Math.max(zoom, map.getZoom() + 1)), duration: 400 });
      });
      bubbles.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(g.at).addTo(map));
    }
  };

  // Places sharing one spot: a small list over the bubble; picking one opens its popup.
  const listPopup = new maplibregl.Popup({ offset: 18, maxWidth: 'min(280px, calc(100vw - 32px))', focusAfterOpen: false });
  const listGroup = (g: Group) => {
    const box = document.createElement('div');
    box.className = 'group-list';
    const head = document.createElement('div');
    head.className = 'popup-meta';
    head.textContent = `${g.ids.length} places here`;
    box.append(head);
    for (const id of g.ids) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'group-item';
      b.textContent = points.find((p) => p.id === id)!.name;
      b.addEventListener('click', () => {
        listPopup.remove();
        on.click(id);
      });
      box.append(b);
    }
    listPopup.setLngLat(g.at).setDOMContent(box).addTo(map);
  };

  let signature = '';
  const regroup = (force = false) => {
    const next = makeGroups();
    const sig = next.map((g) => g.ids.join(',')).join('|');
    if (sig === signature && !force) return;
    signature = sig;
    groups = next;
    (map.getSource(LABELS) as maplibregl.GeoJSONSource | undefined)?.setData(data());
    drawBubbles();
    layout();
    on.grouped(new Set(groups.filter((g) => g.ids.length > 1).flatMap((g) => g.ids)));
    map.getContainer().dataset.groups = groups.filter((g) => g.ids.length > 1).map((g) => g.ids.length).join(','); // for tests
  };
  let regroupFrame = 0;
  const scheduleRegroup = () => {
    if (!regroupFrame) regroupFrame = requestAnimationFrame(() => ((regroupFrame = 0), regroup()));
  };
  map.on('zoom', scheduleRegroup);
  map.on('resize', scheduleRegroup);

  // Every dot's and bubble's space, for the map's own labels.
  const data = () => ({
    type: 'FeatureCollection' as const,
    features: groups.map((g) => ({
      type: 'Feature' as const,
      properties: { size: g.ids.length === 1 ? 1 : 1.5 },
      geometry: { type: 'Point' as const, coordinates: g.at },
    })),
  });
  // What sits over the map: its buttons (+, −, location), the attribution, and anything
  // the page floats over it (the phone search box, marked data-map-overlay). Each is an
  // invisible box the size of the thing, pinned to wherever it is on screen: the point
  // under its center is re-found as the map moves.
  const overlayBoxes = () => {
    const host = map.getContainer();
    const h = host.getBoundingClientRect();
    const corner = (sel: string) => {
      const rs = [...host.querySelectorAll(sel)].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height);
      return rs.length
        ? [{ left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) }]
        : [];
    };
    const floating = [...document.querySelectorAll<HTMLElement>('[data-map-overlay]')]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .map((el) => el.getBoundingClientRect());
    const before = JSON.stringify(overlayRects);
    overlayRects = [
      ...['top-left', 'top-right', 'bottom-left', 'bottom-right'].flatMap((c) => corner(`.maplibregl-ctrl-${c} > .maplibregl-ctrl`)),
      ...floating,
    ]
      .map((r) => ({
        // In the map's own pixels, clipped to it, with a little clearance.
        left: Math.max(0, r.left - h.left - OVERLAY_PAD_PX),
        top: Math.max(0, r.top - h.top - OVERLAY_PAD_PX),
        right: Math.min(h.width, r.right - h.left + OVERLAY_PAD_PX),
        bottom: Math.min(h.height, r.bottom - h.top + OVERLAY_PAD_PX),
      }))
      .filter((r) => r.right - r.left >= 1 && r.bottom - r.top >= 1);
    if (JSON.stringify(overlayRects) !== before && !map.isMoving()) afresh = true; // a button came or went
    return overlayRects;
  };
  let overlayRects: Rect[] = [];
  const toBoxes = (rects: Rect[]) =>
    rects.map((r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, w: Math.round(r.right - r.left), h: Math.round(r.bottom - r.top) }));
  const placeOverlays = () => {
    const overlays = overlayBoxes();
    const source = map.getSource(OVERLAYS) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    // One invisible image per size, sizes rounded up so there are few.
    const up = (n: number) => Math.ceil(n / 8) * 8;
    const boxes = [...toBoxes(overlays), ...toBoxes(namesShowing()).map((b) => ({ ...b, w: up(b.w), h: up(b.h) }))];
    const features = boxes.map((box) => {
      const id = `${OVERLAYS}-${box.w}x${box.h}`;
      if (!map.hasImage(id)) map.addImage(id, { width: box.w, height: box.h, data: new Uint8Array(box.w * box.h * 4) });
      const at = map.unproject([box.x, box.y]);
      return { type: 'Feature' as const, properties: { image: id }, geometry: { type: 'Point' as const, coordinates: [at.lng, at.lat] } };
    });
    source.setData({ type: 'FeatureCollection', features });
    reservedAt = performance.now();
  };
  let reservedAt = 0;
  let overlayFrame = 0;
  const schedulePlaceOverlays = () => {
    if (!overlayFrame) overlayFrame = requestAnimationFrame(() => ((overlayFrame = 0), placeOverlays(), layout()));
  };
  map.on('move', () => {
    if (performance.now() - reservedAt > RESERVE_MS) schedulePlaceOverlays();
  });
  map.on('moveend', schedulePlaceOverlays);
  map.on('resize', schedulePlaceOverlays);
  phone?.addEventListener('change', schedulePlaceOverlays); // the buttons switch corners
  // The attribution opens and closes; the search box can move with the page.
  new ResizeObserver(schedulePlaceOverlays).observe(map.getContainer());
  addEventListener('scroll', schedulePlaceOverlays, { passive: true });
  map.getContainer().addEventListener('click', schedulePlaceOverlays);

  // The names.
  interface Name {
    point: LabelPoint;
    el: HTMLElement;
    size: Size;
    home: Home;
    /** Where it's going, from its dot, and how far from that it's drawn (while gliding). */
    offset: XY;
    behind: XY;
    /** The glide's speed, in px a ms, and the furthest behind it has been. */
    speed: XY;
    far: number;
    shown: boolean;
    hiddenAt: number;
    /** Its dot is off the visible map. */
    off: boolean;
  }
  let names: Name[] = [];
  const layer = document.createElement('div');
  layer.className = 'map-names';
  layer.setAttribute('aria-hidden', 'true'); // the dots carry the names for screen readers
  map.getCanvas().after(layer); // under the dots and popups
  const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const makeName = (point: LabelPoint): Name => {
    const el = document.createElement('div');
    el.className = 'map-name';
    el.dataset.id = point.id;
    const text = document.createElement('span');
    text.textContent = point.name;
    el.append(text);
    // After the map's own click, which closes any open popup.
    el.addEventListener('click', () => setTimeout(() => on.click(point.id)));
    el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && on.hover(point.id));
    el.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && on.hover(null));
    return { point, el, size: { w: 0, h: 0 }, home: HOMES[0], offset: { ...ZERO }, behind: { ...ZERO }, speed: { ...ZERO }, far: 0, shown: false, hiddenAt: 0, off: true };
  };

  const namesShowing = () =>
    names.filter((n) => n.shown).map((n) => boxAt(n.size, map.project(n.point.at), n.offset));

  /** One step of a glide: a spring with no bounce, so it starts and stops softly, and a
      change of course midway doesn't show. */
  const glide = (n: Name, dt: number) => {
    n.far = Math.max(n.far, length(n.behind));
    const rate = 6 / Math.min(GLIDE_MAX_MS, GLIDE_MIN_MS + n.far * GLIDE_MS_PER_PX);
    const e = Math.exp(-rate * dt);
    for (const k of ['x', 'y'] as const) {
      const c = n.speed[k] + rate * n.behind[k];
      n.behind[k] = (n.behind[k] + c * dt) * e;
      n.speed[k] = (n.speed[k] - rate * c * dt) * e;
    }
    if (stillMotion.matches || (length(n.behind) < 0.5 && length(n.speed) < 0.02)) stopGlide(n);
  };
  const stopGlide = (n: Name) => {
    n.behind = { ...ZERO };
    n.speed = { ...ZERO };
    n.far = 0;
  };
  /** Before moving from `n.offset` to `to`: whatever is too fast is left to the glide. */
  const follow = (n: Name, to: XY, dt: number) => {
    const move = minus(to, n.offset);
    const d = length(move);
    const most = (PUSH_SPEED * dt) / 1000;
    if (stillMotion.matches || d <= most) return;
    const left = 1 - most / d;
    n.behind = minus(n.behind, { x: move.x * left, y: move.y * left });
  };
  let drawnAt = performance.now();
  let glideFrame = 0;
  // Placed afresh, in list order, rather than staying put: when the results or the zoom
  // change, and until the map first settles, so what shows doesn't depend on how it got there.
  let afresh = true;
  let settled = false;
  let placedZoom = NaN;
  const layout = () => {
    const now = performance.now();
    const dt = Math.min(MAX_STEP_MS, now - drawnAt);
    drawnAt = now;
    const host = map.getContainer().getBoundingClientRect();
    const visible = (inset: number): Rect => ({
      left: Math.max(0, -host.left) + inset,
      top: Math.max(0, -host.top) + inset,
      right: Math.min(host.width, innerWidth - host.left) - inset,
      bottom: Math.min(host.height, innerHeight - host.top) - inset,
    });
    const view = visible(EDGE_INSET_PX);
    const outer = visible(FADE_OUT_PX);
    const inner = visible(FADE_IN_PX);

    // Dots and bubbles on screen, and what floats over the map.
    const alone = new Set<string>();
    const blocks: { id: string | null; r: Rect }[] = overlayRects.map((r) => ({ id: null, r }));
    for (const g of groups) {
      const p = map.project(g.at);
      const c = g.ids.length === 1 ? DOT_CLEAR_PX : BUBBLE_CLEAR_PX;
      if (g.ids.length === 1) alone.add(g.ids[0]);
      const r = { left: p.x - c, top: p.y - c, right: p.x + c, bottom: p.y + c };
      if (overlaps(r, view)) blocks.push({ id: g.ids.length === 1 ? g.ids[0] : null, r });
    }

    const placed: Rect[] = [];
    const visibleZoom = map.getZoom() >= LABEL_ZOOM;
    let gliding = false;
    const fresh = afresh;
    afresh = !settled;
    for (const n of fresh ? names : [...names.filter((n) => n.shown), ...names.filter((n) => !n.shown)]) {
      glide(n, dt);
      const at = map.project(n.point.at);
      const area = n.off ? inner : outer;
      n.off = at.x < area.left || at.x > area.right || at.y < area.top || at.y > area.bottom;
      const fits = (home: Home, pad: number): XY | null => {
        const to = offsetFor(home, n.size, at, view);
        const r = boxAt(n.size, at, to);
        if (!inside(r, view)) return null;
        if (blocks.some((b) => b.id !== n.point.id && overlaps(r, b.r, pad === STAY_PAD_PX ? 0 : 2))) return null;
        return placed.some((o) => overlaps(r, o, pad)) ? null : to;
      };
      let to: XY | null = null;
      if (visibleZoom && !n.off && alone.has(n.point.id)) {
        const fading = !n.shown && now - n.hiddenAt <= FADE_MS;
        if (n.shown && !fresh) {
          to = fits(n.home, STAY_PAD_PX);
          if (to !== null) follow(n, to, dt);
        }
        // Still fading out: back where it was, or once it's gone, wherever there's room.
        else if (fading) {
          to = fits(n.home, MOVE_PAD_PX);
          if (to !== null) follow(n, to, dt);
        }
        if (fading) gliding = true;
        if (fading && fresh) afresh = true; // try again once it's gone
        if (to === null && !fading) {
          // Already showing: the least of a move. Otherwise (or afresh) the best spot.
          for (const home of n.shown && !fresh ? nearest(HOMES, n.offset, n.size, at, view) : HOMES) {
            if ((to = fits(home, MOVE_PAD_PX)) === null) continue;
            // Moving to a new home: drawn where it was, then gliding there.
            if (n.shown) n.behind = minus(plus(n.offset, n.behind), to);
            n.home = home;
            break;
          }
        }
      }
      if (to !== null) {
        if (!n.shown && now - n.hiddenAt > FADE_MS) stopGlide(n); // appears in place
        n.offset = to;
        placed.push(boxAt(n.size, at, to));
      } else if (n.shown) {
        n.hiddenAt = now;
      }
      n.shown = to !== null;
      n.el.classList.toggle('is-shown', n.shown);
      // A name fading out keeps following its dot until it's gone.
      if (!n.shown) {
        if (now - n.hiddenAt > FADE_MS) continue;
        // Pushed by the edge as before, so it doesn't stop dead.
        const to = offsetFor(n.home, n.size, at, view);
        follow(n, to, dt);
        n.offset = to;
      }
      const behind = n.behind.x !== 0 || n.behind.y !== 0;
      gliding ||= behind;
      const p = plus(n.offset, n.behind);
      let x = at.x + p.x - n.size.w / 2;
      let y = at.y + p.y - n.size.h / 2;
      // Mid-glide or fading, the edge can overtake it: kept on screen meanwhile.
      x = Math.max(view.left, Math.min(view.right - n.size.w, x));
      y = Math.max(view.top, Math.min(view.bottom - n.size.h, y));
      if (!map.isMoving() && !behind) [x, y] = [Math.round(x), Math.round(y)]; // sharp at rest
      n.el.style.transform = `translate(${x}px, ${y}px)`;
    }
    layer.classList.toggle('is-moving', gliding || map.isMoving());
    if (settled && !gliding && !afresh) map.getContainer().dataset.settled = ''; // for tests
    if (gliding && !glideFrame) glideFrame = requestAnimationFrame(() => ((glideFrame = 0), layout()));
  };
  map.on('move', layout);
  map.on('moveend', () => {
    if (map.getZoom() !== placedZoom) afresh = true;
    placedZoom = map.getZoom();
    layout();
  });
  map.once('idle', () => {
    overlayBoxes();
    settled = true;
    afresh = true; // once more, and again after any fades (see layout)
    layout();
  });
  map.on('resize', () => ((afresh = true), layout()));

  const add = () => {
    if (map.getSource(LABELS)) return;
    if (!map.hasImage('dot-space')) {
      map.addImage('dot-space', { width: DOT_SPACE_PX, height: DOT_SPACE_PX, data: new Uint8Array(DOT_SPACE_PX * DOT_SPACE_PX * 4) });
    }
    map.addSource(LABELS, { type: 'geojson', data: data() });
    // MapLibre places the topmost layer first, so these are claimed before any of the
    // map's own labels looks for room.
    map.addLayer({
      id: DOTS,
      type: 'symbol',
      source: LABELS,
      minzoom: LABEL_ZOOM,
      layout: {
        'icon-image': 'dot-space',
        'icon-size': ['get', 'size'], // a bubble reserves more than a dot
        'icon-allow-overlap': true, // always reserve it…
        'icon-ignore-placement': false, // …so names keep off it
      },
    });
    map.addSource(OVERLAYS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: OVERLAYS,
      type: 'symbol',
      source: OVERLAYS,
      layout: { 'icon-image': ['get', 'image'], 'icon-allow-overlap': true, 'icon-ignore-placement': false },
    });
    placeOverlays();
  };
  // The style arrives asynchronously (and again if it's ever swapped); add the layer each time.
  map.on('style.load', add);
  if (map.isStyleLoaded()) add();

  let lit: string | null = null;
  return {
    set(next: LabelPoint[]) {
      points = next;
      lit = null;
      if (pinned && !next.some((p) => p.id === pinned)) pinned = null;
      for (const n of names) n.el.remove();
      names = next.map(makeName);
      layer.append(...names.map((n) => n.el));
      // Fitted to the text itself: a wrapped line leaves slack in its box.
      const sizes = names.map((n) => (n.el.firstElementChild as HTMLElement).getBoundingClientRect());
      const heights = names.map((n) => n.el.offsetHeight);
      names.forEach((n, i) => {
        n.size = { w: Math.ceil(sizes[i].width) + 2, h: Math.ceil(heights[i]) };
        n.el.style.width = `${n.size.w}px`;
        n.el.style.height = `${n.size.h}px`;
      });
      overlayBoxes();
      afresh = true;
      regroup(true);
      schedulePlaceOverlays();
      map.getContainer().dataset.labels = next.map((p) => p.name).join('|'); // for tests
    },
    /** Keep one place out of any group, e.g. while its popup is open (or none). */
    pin(id: string | null) {
      if (id === pinned) return;
      pinned = id;
      regroup();
    },
    /** Highlight one place's name (or none). */
    highlight(id: string | null) {
      if (id === lit) return;
      lit = id;
      for (const n of names) n.el.classList.toggle('is-hover', n.point.id === id);
      map.getContainer().dataset.highlight = id ?? ''; // for tests
    },
  };
}

/** A place's dot. Clickable ones are buttons that open the marker's popup. */
export function placeMarker(at: LngLat, label?: string, clickable = true) {
  return new maplibregl.Marker({ element: dot('place', label, clickable), anchor: 'center' }).setLngLat(at);
}

/**
 * A map button (under + and −) that shows where you are. `onClick` does the work; the
 * button reflects it via `setState`: 'idle', 'busy' (locating) or 'on' (shown).
 */
export function locateControl(onClick: () => void, label = 'Show my location') {
  const group = document.createElement('div');
  group.className = 'maplibregl-ctrl maplibregl-ctrl-group';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-locate';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.5l7.5 3L13.5 21z" /></svg>';
  button.addEventListener('click', onClick);
  group.append(button);
  const control: maplibregl.IControl = { onAdd: () => group, onRemove: () => group.remove() };
  return {
    control,
    button,
    setState(state: 'idle' | 'busy' | 'on') {
      button.dataset.state = state;
      button.setAttribute('aria-pressed', String(state === 'on'));
      button.disabled = state === 'busy';
    },
  };
}

/** The "you are here" marker. */
export const youMarker = () => {
  const el = dot('you');
  el.title = 'You are here';
  return new maplibregl.Marker({ element: el, anchor: 'center' });
};

/** A route line on the map (blue, with a dark edge), under the dots. */
export function routeLine(map: maplibregl.Map) {
  const ID = 'route';
  let line: LngLat[] = [];
  const data = () => ({
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: line },
  });
  const add = () => {
    if (map.getSource(ID)) return;
    map.addSource(ID, { type: 'geojson', data: data() });
    const layout = { 'line-join': 'round' as const, 'line-cap': 'round' as const };
    map.addLayer({ id: `${ID}-edge`, type: 'line', source: ID, layout, paint: { 'line-color': '#0b0c18', 'line-width': 8, 'line-opacity': 0.7 } });
    map.addLayer({ id: ID, type: 'line', source: ID, layout, paint: { 'line-color': '#4ea1ff', 'line-width': 4.5 } });
  };
  map.on('style.load', add);
  if (map.isStyleLoaded()) add();
  const set = (next: LngLat[]) => {
    line = next;
    (map.getSource(ID) as maplibregl.GeoJSONSource | undefined)?.setData(data());
  };

  // Drawing: the line grows from its start (you) to its end (the place), once the map has
  // finished moving to fit it. Instant for anyone who has asked for reduced motion.
  const DRAW_MS = 1000;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  let frame = 0;
  let pending: (() => void) | null = null;
  const stop = () => {
    cancelAnimationFrame(frame);
    if (pending) map.off('moveend', pending);
    pending = null;
  };
  const draw = (full: LngLat[]) => {
    if (reduceMotion.matches) return set(full);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / DRAW_MS);
      set(partialLine(full, ease(t)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  return {
    show(full: LngLat[]) {
      stop();
      set([]);
      if (!map.isMoving()) return draw(full);
      pending = () => {
        pending = null;
        draw(full);
      };
      map.once('moveend', pending);
    },
    clear() {
      stop();
      set([]);
    },
  };
}

export { maplibregl };
