/**
 * Pan/zoom math for the large image view. Pure functions, no DOM.
 *
 * The image is laid out "fitted" (fw × fh) and centred in a viewport of vw × vh. A view `{ s, x, y }`
 * scales it by `s` and moves its centre by (x, y) px from the viewport centre. Points passed in are in
 * viewport coordinates relative to the viewport centre.
 */

export interface ZoomView {
  s: number;
  x: number;
  y: number;
}

export interface ZoomBox {
  vw: number;
  vh: number;
  fw: number;
  fh: number;
  /** Maximum scale. */
  max: number;
}

export const IDENTITY: ZoomView = { s: 1, x: 0, y: 0 };

/** Scale used when clicking to zoom in. */
export const CLICK_SCALE = 3;
/** Factor for one +/- key press or zoom-button click. */
export const STEP_FACTOR = 1.6;
/** Upper bound for the maximum scale, whatever the image resolution. */
const MAX_SCALE_CAP = 48;

export const isZoomed = (v: ZoomView) => v.s > 1.001;

/** Size of an image with aspect aw:ah fitted into vw × vh. */
export function fitSize(vw: number, vh: number, aw: number, ah: number): { fw: number; fh: number } {
  if (!(vw > 0 && vh > 0 && aw > 0 && ah > 0)) return { fw: 0, fh: 0 };
  const k = Math.min(vw / aw, vh / ah);
  return { fw: aw * k, fh: ah * k };
}

/**
 * Maximum scale: up to 2 screen pixels per image pixel of the best available version (so the full
 * resolution can be inspected), but always at least CLICK_SCALE so even small images zoom a bit.
 */
export function maxScale(fw: number, nativeW: number): number {
  if (!(fw > 0)) return CLICK_SCALE;
  return Math.min(MAX_SCALE_CAP, Math.max(CLICK_SCALE, (2 * nativeW) / fw));
}

/** Clamp scale to [1, max] and keep the image covering the viewport (or centred, if smaller). */
export function clampView(v: ZoomView, b: ZoomBox): ZoomView {
  const s = Math.min(b.max, Math.max(1, v.s));
  if (s <= 1.001) return IDENTITY;
  const lx = Math.max(0, (s * b.fw - b.vw) / 2);
  const ly = Math.max(0, (s * b.fh - b.vh) / 2);
  return { s, x: Math.max(-lx, Math.min(lx, v.x)), y: Math.max(-ly, Math.min(ly, v.y)) };
}

/** Zoom to scale `s` keeping the image point under (px, py) fixed. */
export function zoomTo(v: ZoomView, b: ZoomBox, s: number, px = 0, py = 0): ZoomView {
  const target = Math.min(b.max, Math.max(1, s));
  const k = target / v.s;
  return clampView({ s: target, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, b);
}

export const zoomBy = (v: ZoomView, b: ZoomBox, factor: number, px = 0, py = 0) => zoomTo(v, b, v.s * factor, px, py);

export const panBy = (v: ZoomView, b: ZoomBox, dx: number, dy: number) =>
  clampView({ s: v.s, x: v.x + dx, y: v.y + dy }, b);

/** Click: zoom in at the point, or reset when already zoomed. */
export function toggleAt(v: ZoomView, b: ZoomBox, px: number, py: number): ZoomView {
  return isZoomed(v) ? IDENTITY : zoomTo(v, b, CLICK_SCALE, px, py);
}

/** Zoom factor for a wheel event (trackpad pinch arrives as ctrl+wheel with small deltas). */
export function wheelFactor(deltaY: number, deltaMode: number, ctrlKey: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const k = ctrlKey ? 0.01 : 0.002;
  return Math.exp(-Math.max(-300, Math.min(300, px)) * k);
}

/**
 * Two-finger pinch: start view `v0` with finger midpoint `p0` and distance `d0`; now midpoint `p1` and
 * distance `d1`. The image point under the starting midpoint follows the fingers.
 */
export function pinch(
  v0: ZoomView,
  b: ZoomBox,
  p0: [number, number],
  d0: number,
  p1: [number, number],
  d1: number,
): ZoomView {
  const s = Math.min(b.max, Math.max(1, (v0.s * d1) / Math.max(1, d0)));
  const lx = (p0[0] - v0.x) / v0.s;
  const ly = (p0[1] - v0.y) / v0.s;
  return clampView({ s, x: p1[0] - lx * s, y: p1[1] - ly * s }, b);
}

/** Whether the point (relative to the viewport centre) lies on the image. */
export function hitsImage(v: ZoomView, b: ZoomBox, px: number, py: number): boolean {
  return Math.abs(px - v.x) <= (v.s * b.fw) / 2 && Math.abs(py - v.y) <= (v.s * b.fh) / 2;
}

/**
 * Whether the full-resolution version may be displayed: it must exist and its decoded bitmap must stay
 * within `maxPixels` (very large scans can exceed 500 megapixels, too much for a browser to decode).
 */
export function canUseFull(full: { w: number; h: number } | undefined, maxPixels: number): boolean {
  return !!full && full.w * full.h <= maxPixels;
}

/** Decoded-pixel budget for full-resolution images: lower on phones and low-memory devices. */
export function fullPixelBudget(env: { deviceMemory?: number; coarsePointer?: boolean }): number {
  if (env.coarsePointer || (env.deviceMemory !== undefined && env.deviceMemory <= 4)) return 25e6;
  return 50e6;
}

/** Whether the shown image (naturalW px wide) is too coarse for the current on-screen width. */
export function needsSharper(v: ZoomView, b: ZoomBox, naturalW: number, dpr: number): boolean {
  return naturalW > 0 && v.s * b.fw * dpr > naturalW * 1.05;
}
