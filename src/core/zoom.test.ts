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
  WheelSwipe,
  wheelFactor,
  wheelHint,
  wheelIntent,
  WheelClassifier,
  isWheelMode,
  type WheelDevice,
  wheelPixels,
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

  it('normalizes wheel deltas to pixels', () => {
    const e = { deltaX: 0, deltaY: 3, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false };
    expect(wheelPixels(e, 800, 600)).toEqual([0, 3]);
    expect(wheelPixels({ ...e, deltaMode: 1 }, 800, 600)).toEqual([0, 48]);
    expect(wheelPixels({ ...e, deltaX: -1, deltaY: 1, deltaMode: 2 }, 800, 600)).toEqual([-800, 600]);
    // Shift + mouse wheel scrolls horizontally.
    expect(wheelPixels({ ...e, shiftKey: true }, 800, 600)).toEqual([3, 0]);
    expect(wheelPixels({ ...e, deltaX: 5, shiftKey: true }, 800, 600)).toEqual([5, 3]);
  });

  it('decides what a wheel event does from modifiers, device and mode', () => {
    const plain = { ctrlKey: false, metaKey: false };
    // Ctrl/cmd + wheel (and trackpad pinch) always zoom.
    expect(wheelIntent({ ...plain, ctrlKey: true }, 'trackpad', 'pan', false)).toBe('zoom');
    expect(wheelIntent({ ...plain, metaKey: true }, 'mouse', 'pan', true)).toBe('zoom');
    // Auto: a mouse wheel zooms; a trackpad scroll pans when zoomed and does nothing otherwise.
    expect(wheelIntent(plain, 'mouse', 'auto', false)).toBe('zoom');
    expect(wheelIntent(plain, 'mouse', 'auto', true)).toBe('zoom');
    expect(wheelIntent(plain, 'trackpad', 'auto', true)).toBe('pan');
    expect(wheelIntent(plain, 'trackpad', 'auto', false)).toBe('idle');
    // Overrides.
    expect(wheelIntent(plain, 'trackpad', 'zoom', false)).toBe('zoom');
    expect(wheelIntent(plain, 'mouse', 'pan', true)).toBe('pan');
    expect(wheelIntent(plain, 'mouse', 'pan', false)).toBe('idle');
    expect(isWheelMode('pan')).toBe(true);
    expect(isWheelMode('scroll')).toBe(false);
  });

  it('turns wheel deltas into zoom factors', () => {
    // Trackpad pinch: proportional to the many small deltas.
    expect(wheelFactor(-5, 'trackpad')).toBeCloseTo(Math.exp(0.05));
    expect(wheelFactor(1e6, 'trackpad')).toBeCloseTo(Math.exp(-0.5));
    // Mouse wheel: ~×1.22 per 100 px notch, small mac ticks still zoom, huge deltas are capped.
    expect(wheelFactor(-100, 'mouse')).toBeCloseTo(Math.exp(0.2));
    expect(wheelFactor(4.000244140625, 'mouse')).toBeCloseTo(Math.exp(-0.1));
    expect(wheelFactor(-1e6, 'mouse')).toBeCloseTo(Math.exp(0.6));
    expect(wheelFactor(0, 'mouse')).toBe(1);
  });

  it('steps once per horizontal swipe and ignores momentum', () => {
    const sw = new WheelSwipe(120, 300);
    let t = 0;
    const run = (dx: number, dy: number, n: number, dt = 16) => {
      const out: number[] = [];
      for (let i = 0; i < n; i++) out.push(sw.push(dx, dy, (t += dt)));
      return out.filter(Boolean);
    };
    // Fingers move left (deltaX > 0): one step to the next photo, then a long momentum tail does nothing.
    expect(run(30, 2, 10)).toEqual([1]);
    expect(run(8, 0, 80)).toEqual([]);
    // After a quiet pause, the next swipe (to the right) steps back.
    t += 400;
    expect(run(-40, 0, 5)).toEqual([-1]);
    // Mostly vertical or too short gestures do not step.
    t += 400;
    expect(run(20, 30, 20)).toEqual([]);
    t += 400;
    expect(run(20, 0, 5)).toEqual([]);
    // Small gestures separated by pauses do not add up.
    t += 400;
    expect(run(20, 0, 5)).toEqual([]);
    // A gesture that was used to pan or zoom cannot step, even if it continues after the zoom reset.
    t += 400;
    sw.lock((t += 16));
    expect(run(50, 0, 20)).toEqual([]);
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

describe('wheel device classifier', () => {
  type Ev = { deltaX?: number; deltaY?: number; deltaMode?: number; shiftKey?: boolean; dt?: number };
  /** Feed a sequence of events (dt = ms since the previous event) and return the device per event. */
  function feed(c: InstanceType<typeof WheelClassifier>, events: Ev[], start = 0): (WheelDevice | null)[] {
    let t = start;
    return events.map((e) => {
      t += e.dt ?? 16;
      return c.classify({ deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ...e }, t);
    });
  }
  const only = (xs: (WheelDevice | null)[]) => [...new Set(xs)];

  it('Mac trackpad two-finger scroll (small integral deltas, some horizontal)', () => {
    const c = new WheelClassifier();
    const ys = [1, 3, 6, 10, 14, 12, 9, 7, 5, 4, 3, 2, 2, 1, 1];
    expect(
      only(
        feed(
          c,
          ys.map((deltaY) => ({ deltaY })),
        ),
      ),
    ).toEqual(['trackpad']);
    expect(
      only(
        feed(new WheelClassifier(), [
          { deltaX: 2, deltaY: 6 },
          { deltaX: 4, deltaY: 9 },
        ]),
      ),
    ).toEqual(['trackpad']);
    // Starting with mid-sized integral deltas: the first event is held, the next one (a frame later) decides.
    expect(feed(new WheelClassifier(), [{ deltaY: 8 }, { deltaY: 12 }, { deltaY: 60 }])).toEqual([
      null,
      'trackpad',
      'trackpad',
    ]);
  });

  it('Mac trackpad pinch (ctrl + fractional deltas)', () => {
    const c = new WheelClassifier();
    const ys = [-0.37, -1.2, -2.85, -3.6, -2.1, -0.9];
    expect(
      only(
        feed(
          c,
          ys.map((deltaY) => ({ deltaY })),
        ),
      ),
    ).toEqual(['trackpad']);
  });

  it('Chrome/Edge mouse wheel (100 px notches, slow or fast)', () => {
    const c = new WheelClassifier();
    expect(
      only(
        feed(c, [
          { deltaY: 100, dt: 500 },
          { deltaY: 100, dt: 90 },
          { deltaY: -100, dt: 400 },
        ]),
      ),
    ).toEqual(['mouse']);
    // A fast spin sends notches every few ms; still a mouse.
    expect(
      only(
        feed(
          c,
          Array.from({ length: 10 }, () => ({ deltaY: 100, dt: 8 })),
          5000,
        ),
      ),
    ).toEqual(['mouse']);
    // Display scaling: 125 px notches; Linux: 53 px.
    expect(wheelHint({ deltaX: 0, deltaY: 125, deltaMode: 0, shiftKey: false })).toBe('mouse');
    expect(wheelHint({ deltaX: 0, deltaY: -53, deltaMode: 0, shiftKey: false })).toBe('mouse');
    // Shift + wheel arrives as horizontal 100 px steps.
    expect(wheelHint({ deltaX: 100, deltaY: 0, deltaMode: 0, shiftKey: true })).toBe('mouse');
  });

  it('Firefox line-mode mouse wheel and mac wheel ticks', () => {
    const c = new WheelClassifier();
    expect(
      only(
        feed(c, [
          { deltaY: 3, deltaMode: 1 },
          { deltaY: 3, deltaMode: 1, dt: 60 },
        ]),
      ),
    ).toEqual(['mouse']);
    expect(
      only(feed(new WheelClassifier(), [{ deltaY: 4.000244140625 }, { deltaY: 12.000732421875, dt: 30 }])),
    ).toEqual(['mouse']);
  });

  it('Magic Mouse-like smooth scrolling counts as a trackpad (it pans)', () => {
    const c = new WheelClassifier();
    c.recent = 'mouse';
    const ys = [0.5, 1.25, 2.75, 4.5, 6.25, 5.5, 3.75, 2.25, 1.5, 0.75];
    expect(
      only(
        feed(
          c,
          ys.map((deltaY, i) => ({ deltaY, deltaX: i % 3 === 0 ? 0.25 : 0 })),
        ),
      ),
    ).toEqual(['trackpad']);
  });

  it('decides held events by rate, or as a lone mouse notch on timeout', () => {
    // Mouse notches of a mid-sized integral delta, 60 ms apart.
    const m = new WheelClassifier();
    m.recent = 'trackpad';
    expect(feed(m, [{ deltaY: 40 }, { deltaY: 40, dt: 60 }, { deltaY: 1, dt: 60 }])).toEqual([null, 'mouse', 'mouse']);
    // A single ambiguous notch with nothing following.
    const lone = new WheelClassifier();
    lone.recent = 'trackpad';
    expect(feed(lone, [{ deltaY: 30 }])).toEqual([null]);
    expect(lone.pending).toBe(true);
    expect(lone.timeout()).toBe('mouse');
    expect(lone.pending).toBe(false);
    // timeout() without a held event keeps the last device.
    expect(feed(lone, [{ deltaY: 1.5, dt: 1000 }])).toEqual(['trackpad']);
    expect(lone.timeout()).toBe('trackpad');
  });

  it('starts a new decision after a pause and remembers the last device', () => {
    const c = new WheelClassifier();
    expect(only(feed(c, [{ deltaY: 100 }, { deltaY: 100, dt: 80 }]))).toEqual(['mouse']);
    expect(only(feed(c, [{ deltaY: 1.5, dt: 1000 }, { deltaY: 3 }]))).toEqual(['trackpad']);
    expect(c.recent).toBe('trackpad');
    // The decision holds for the whole burst, even if later events look like a wheel.
    expect(only(feed(c, [{ deltaY: 100 }, { deltaY: 120 }]))).toEqual(['trackpad']);
  });
});
