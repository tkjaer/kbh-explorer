import { describe, expect, it } from 'vitest';
import {
  IDENTITY,
  canUseFull,
  clampView,
  fitSize,
  fullPixelBudget,
  hitsImage,
  isZoomed,
  maxScale,
  needsSharper,
  panBy,
  pinch,
  toggleAt,
  wheelFactor,
  zoomBy,
  zoomTo,
  type ZoomBox,
  type ZoomView,
} from './zoom.ts';

const box: ZoomBox = { vw: 800, vh: 600, fw: 800, fh: 400, max: 10 };

/** Image point (relative to image centre, in fitted px) under viewport point p. */
const imagePoint = (v: ZoomView, px: number, py: number) => [(px - v.x) / v.s, (py - v.y) / v.s];

describe('zoom math', () => {
  it('fits images into the viewport', () => {
    expect(fitSize(800, 600, 2000, 1000)).toEqual({ fw: 800, fh: 400 });
    expect(fitSize(800, 600, 1000, 2000)).toEqual({ fw: 300, fh: 600 });
    expect(fitSize(0, 600, 1, 1)).toEqual({ fw: 0, fh: 0 });
  });

  it('computes a max scale from the native resolution', () => {
    expect(maxScale(800, 2000)).toBe(5);
    expect(maxScale(800, 500)).toBe(3);
    expect(maxScale(100, 30000)).toBe(48);
    expect(maxScale(0, 2000)).toBe(3);
  });

  it('keeps the point under the cursor fixed when zooming', () => {
    const v = zoomTo(IDENTITY, box, 3, 200, 100);
    expect(v.s).toBe(3);
    expect(imagePoint(v, 200, 100)).toEqual(imagePoint(IDENTITY, 200, 100));
    const v2 = zoomBy(v, box, 1.5, -50, 20);
    const [ax, ay] = imagePoint(v, -50, 20);
    const [bx, by] = imagePoint(v2, -50, 20);
    expect(bx).toBeCloseTo(ax);
    expect(by).toBeCloseTo(ay);
  });

  it('clamps scale and pan so the image keeps covering the viewport', () => {
    expect(clampView({ s: 0.5, x: 30, y: 30 }, box)).toEqual(IDENTITY);
    expect(clampView({ s: 99, x: 0, y: 0 }, box).s).toBe(10);
    // At s=2 the image is 1600×800: x may move ±400, y ±100.
    expect(clampView({ s: 2, x: 1000, y: -1000 }, box)).toEqual({ s: 2, x: 400, y: -100 });
    // Image narrower than viewport stays centred on that axis.
    expect(clampView({ s: 1.2, x: 0, y: 50 }, box)).toEqual({ s: 1.2, x: 0, y: 0 });
    // Zooming in at the bottom-right corner shows that corner, clamped to the image edge.
    const v = zoomTo(IDENTITY, box, 3, 400, 300);
    expect(v.x).toBe(-800);
    expect(v.y).toBe(-300);
  });

  it('pans and toggles', () => {
    const v = zoomTo(IDENTITY, box, 2);
    expect(panBy(v, box, 50, 0)).toEqual({ s: 2, x: 50, y: 0 });
    expect(panBy(IDENTITY, box, 50, 50)).toEqual(IDENTITY);
    const t = toggleAt(IDENTITY, box, 0, 0);
    expect(t.s).toBe(3);
    expect(isZoomed(t)).toBe(true);
    expect(toggleAt(t, box, 10, 10)).toEqual(IDENTITY);
    expect(isZoomed(IDENTITY)).toBe(false);
  });

  it('turns wheel deltas into zoom factors', () => {
    expect(wheelFactor(-100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(100, 0, false)).toBeLessThan(1);
    expect(wheelFactor(-3, 1, false)).toBeCloseTo(wheelFactor(-48, 0, false));
    // Trackpad pinch (ctrl+wheel) is more sensitive per pixel.
    expect(wheelFactor(-10, 0, true)).toBeGreaterThan(wheelFactor(-10, 0, false));
    // Huge deltas are bounded.
    expect(wheelFactor(-1e6, 0, false)).toBeCloseTo(Math.exp(0.6));
  });

  it('pinches around the finger midpoint', () => {
    const v = pinch(IDENTITY, box, [100, 50], 100, [100, 50], 200);
    expect(v.s).toBe(2);
    expect(imagePoint(v, 100, 50)).toEqual(imagePoint(IDENTITY, 100, 50));
    // Moving the fingers pans the image along.
    const w = pinch(IDENTITY, box, [100, 50], 100, [130, 40], 200);
    expect(w.x - v.x).toBeCloseTo(30);
    expect(w.y - v.y).toBeCloseTo(-10);
    expect(pinch(IDENTITY, box, [0, 0], 100, [0, 0], 10)).toEqual(IDENTITY);
  });

  it('detects hits on the image', () => {
    expect(hitsImage(IDENTITY, box, 0, 0)).toBe(true);
    expect(hitsImage(IDENTITY, box, 0, 250)).toBe(false);
    expect(hitsImage({ s: 2, x: 0, y: 0 }, box, 0, 250)).toBe(true);
  });

  it('limits full-resolution decoding', () => {
    expect(canUseFull(undefined, 1e9)).toBe(false);
    expect(canUseFull({ w: 5000, h: 4000 }, 50e6)).toBe(true);
    expect(canUseFull({ w: 20000, h: 15000 }, 50e6)).toBe(false);
    expect(fullPixelBudget({})).toBe(50e6);
    expect(fullPixelBudget({ deviceMemory: 4 })).toBe(25e6);
    expect(fullPixelBudget({ coarsePointer: true, deviceMemory: 8 })).toBe(25e6);
  });

  it('asks for a sharper version once the screen out-resolves the image', () => {
    expect(needsSharper(IDENTITY, box, 2000, 2)).toBe(false);
    expect(needsSharper({ s: 3, x: 0, y: 0 }, box, 2000, 1)).toBe(true);
    expect(needsSharper({ s: 2, x: 0, y: 0 }, box, 2000, 1)).toBe(false);
    expect(needsSharper({ s: 2, x: 0, y: 0 }, box, 0, 1)).toBe(false);
  });
});
