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

/** Pixels per line and per page for wheel events reported in lines or pages (`deltaMode` 1 and 2). */
export const WHEEL_LINE_PX = 16;

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/**
 * Wheel deltas in pixels. Lines and pages (Firefox mouse wheels, some OS settings) are converted to
 * pixels; shift + vertical wheel scrolls horizontally, as it does on pages.
 */
export function wheelPixels(e: WheelLike, pageW: number, pageH: number): [number, number] {
  const kx = e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? pageW : 1;
  const ky = e.deltaMode === 1 ? WHEEL_LINE_PX : e.deltaMode === 2 ? pageH : 1;
  const dx = e.deltaX * kx;
  const dy = e.deltaY * ky;
  return e.shiftKey && dx === 0 ? [dy, 0] : [dx, dy];
}

export type WheelDevice = 'mouse' | 'trackpad';
/** User override for what plain scrolling does in the large view. */
export type WheelMode = 'auto' | 'zoom' | 'pan';
export const WHEEL_MODES: readonly WheelMode[] = ['auto', 'zoom', 'pan'];
export const isWheelMode = (v: unknown): v is WheelMode => WHEEL_MODES.includes(v as WheelMode);

/** macOS (Safari, Chrome) reports mouse wheel ticks as multiples of this value. */
const MAC_WHEEL_TICK = 4.000244140625;
/** A pause longer than this starts a new wheel gesture ("burst"). */
export const WHEEL_BURST_GAP_MS = 200;

/**
 * Device guess from a single wheel event, or null when it is ambiguous. Mouse wheels report lines
 * (Firefox), mac wheel ticks, or large integral vertical steps (~100/120 px in Chrome/Edge, 53 on Linux).
 * Trackpads (and smooth-scrolling mice such as the Magic Mouse) report horizontal movement and small or
 * fractional deltas.
 */
export function wheelHint(e: Pick<WheelLike, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>): WheelDevice | null {
  if (e.deltaMode !== 0) return 'mouse';
  // Shift + wheel is turned into horizontal scrolling by some browsers: judge the axis that moved.
  const [x, y] = e.shiftKey && e.deltaY === 0 ? [0, e.deltaX] : [e.deltaX, e.deltaY];
  if (x !== 0) return 'trackpad';
  const a = Math.abs(y);
  if (a === 0) return null;
  if (Math.abs(a / MAC_WHEEL_TICK - Math.round(a / MAC_WHEEL_TICK)) < 1e-6) return 'mouse';
  if (!Number.isInteger(a)) return 'trackpad';
  if (a >= 50) return 'mouse';
  if (a < 4) return 'trackpad';
  return null;
}

/** How long an ambiguous first wheel event is held while waiting for the next one. */
export const WHEEL_PENDING_MS = 50;

/**
 * Tells a physical mouse wheel from a trackpad, once per gesture. The first event of a burst decides if it
 * is unambiguous. Otherwise `classify` returns null and the caller should hold that event: the next event
 * decides using the event rate (trackpads send events every frame, a wheel sends separate notches), or, if
 * none follows within `WHEEL_PENDING_MS`, `timeout()` decides "mouse" (a lone notch). The decision holds
 * until the wheel has been quiet for `WHEEL_BURST_GAP_MS`.
 */
export class WheelClassifier {
  /** The most recently detected device. */
  recent: WheelDevice = 'mouse';
  private last = -Infinity;
  private pendingSince: number | null = null;

  classify(e: Pick<WheelLike, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>, now: number): WheelDevice | null {
    const hint = wheelHint(e);
    const newBurst = now - this.last > WHEEL_BURST_GAP_MS;
    this.last = now;
    if (newBurst) {
      this.pendingSince = null;
      if (!hint) {
        this.pendingSince = now;
        return null;
      }
      return (this.recent = hint);
    }
    if (this.pendingSince !== null) {
      const dt = now - this.pendingSince;
      this.pendingSince = null;
      this.recent = hint ?? (dt < WHEEL_PENDING_MS ? 'trackpad' : 'mouse');
    }
    return this.recent;
  }

  /** Whether a held first event is waiting for a decision. */
  get pending(): boolean {
    return this.pendingSince !== null;
  }

  /** No second event arrived in time: the held event was a lone wheel notch. */
  timeout(): WheelDevice {
    if (this.pendingSince !== null) {
      this.pendingSince = null;
      this.recent = 'mouse';
    }
    return this.recent;
  }
}

/**
 * What a wheel event does in the large view. Ctrl/cmd + wheel (and trackpad pinches, which browsers send as
 * ctrl + wheel) always zoom. Otherwise it depends on the mode: in auto, a mouse wheel zooms and a trackpad
 * two-finger scroll pans (or does nothing when the photo is not zoomed).
 */
export function wheelIntent(
  e: Pick<WheelLike, 'ctrlKey' | 'metaKey'>,
  device: WheelDevice,
  mode: WheelMode,
  zoomed: boolean,
): 'zoom' | 'pan' | 'idle' {
  if (e.ctrlKey || e.metaKey) return 'zoom';
  const plain = mode === 'auto' ? (device === 'mouse' ? 'zoom' : 'pan') : mode;
  if (plain === 'zoom') return 'zoom';
  return zoomed ? 'pan' : 'idle';
}

/**
 * Zoom factor for a wheel delta in pixels. Trackpad pinches send many small deltas and use them directly.
 * A mouse wheel step zooms by a fixed-ish amount (about ×1.2 for a 100 px notch), with a floor so that
 * small mac wheel ticks still zoom noticeably and a cap for very large deltas.
 */
export function wheelFactor(dyPx: number, device: WheelDevice): number {
  if (device === 'trackpad') return Math.exp(-Math.max(-50, Math.min(50, dyPx)) * 0.01);
  if (dyPx === 0) return 1;
  const px = Math.sign(dyPx) * Math.min(300, Math.max(50, Math.abs(dyPx)));
  return Math.exp(-px * 0.002);
}

/**
 * Turns horizontal two-finger swipes (wheel events, not zoomed) into at most one photo step per gesture.
 * Deltas accumulate until they pass `threshold` px with a clearly horizontal direction. After a step, or
 * after `lock()`, further events are ignored until the wheel has been quiet for `quietMs`: macOS keeps
 * sending decaying "momentum" events after the fingers lift, and those must not trigger another step.
 */
export class WheelSwipe {
  private ax = 0;
  private ay = 0;
  private last = -Infinity;
  private locked = false;

  constructor(
    private threshold = 120,
    private quietMs = 300,
  ) {}

  /** Returns 1 (next), -1 (previous) or 0. Positive deltaX (fingers moving left) means next. */
  push(dx: number, dy: number, now: number): -1 | 0 | 1 {
    this.touch(now);
    if (this.locked) return 0;
    this.ax += dx;
    this.ay += dy;
    if (Math.abs(this.ax) >= this.threshold && Math.abs(this.ax) > 2 * Math.abs(this.ay)) {
      this.locked = true;
      return this.ax > 0 ? 1 : -1;
    }
    return 0;
  }

  /** Mark the current wheel gesture as used for something else (zoom or pan), so it cannot step. */
  lock(now: number) {
    this.touch(now);
    this.locked = true;
  }

  private touch(now: number) {
    if (now - this.last > this.quietMs) {
      this.ax = 0;
      this.ay = 0;
      this.locked = false;
    }
    this.last = now;
  }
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
