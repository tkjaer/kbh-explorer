<script lang="ts" module>
  import { WheelClassifier, WheelSwipe, canUseFull, fullPixelBudget } from '../core/zoom.ts';

  /** Whether this device may decode the full-resolution version (see the decode cap in zoom.ts). */
  export function fullAllowedHere(full: { w: number; h: number } | undefined): boolean {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const coarsePointer = matchMedia('(pointer: coarse)').matches;
    return canUseFull(full, fullPixelBudget({ deviceMemory: nav.deviceMemory, coarsePointer }));
  }

  // Shared across photos: a swipe steps to a new photo (a new component), and that swipe's momentum must
  // not step again; the detected wheel device carries over too.
  const swipe = new WheelSwipe();
  const wheelDevice = new WheelClassifier();
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    IDENTITY,
    STEP_FACTOR,
    clampView,
    fitSize,
    hitsImage,
    isZoomed,
    maxScale,
    needsSharper,
    panBy,
    pinch,
    toggleAt,
    wheelFactor,
    wheelIntent,
    WHEEL_MODES,
    WHEEL_PENDING_MS,
    type WheelDevice,
    wheelPixels,
    zoomBy,
    zoomTo,
    type ZoomBox,
    type ZoomView,
  } from '../core/zoom.ts';
  import { fullUrl, largeUrl, thumbUrl } from '../data/kbhAdapter.ts';
  import type { PhotoRecord } from '../data/types.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';

  interface Props {
    rec: PhotoRecord;
    /** Click/tap beside the (unzoomed) image. */
    onBackground: () => void;
  }
  let { rec, onBackground }: Props = $props();

  type Level = 'thumb' | 'large' | 'full';
  const PAD = 16;
  const DRAG_THRESHOLD = 4;

  let stage: HTMLDivElement;
  let vw = $state(0);
  let vh = $state(0);
  let view = $state.raw<ZoomView>(IDENTITY);
  let animate = $state(false);
  let dragging = $state(false);

  // Displayed source; better versions are preloaded and swapped in once loaded.
  // The component is keyed by photo, so the record never changes during its lifetime.
  const img = untrack(() => rec.image);
  let src = $state(thumbUrl(img));
  let level = $state<Level>('thumb');
  let natW = $state(0);
  let loadingFull = $state(false);
  let fullFailed = $state(false);

  const full = fullUrl(img);
  const fullOk = !!full && fullAllowedHere(img.full);
  /** The best version we may show (in pixels across). Large versions are ~2000 px (huge) or ~1000 px (preview) on the long side. */
  const largeLong = /preview/.test(img.large) ? 1000 : 2000;
  const largeW = img.w >= img.h ? largeLong : (largeLong * img.w) / img.h;
  const bestW = $derived(fullOk && !fullFailed ? img.full!.w : Math.max(natW, largeW));

  const fitted = $derived(fitSize(Math.max(0, vw - 2 * PAD), Math.max(0, vh - 2 * PAD), img.w, img.h));
  const box = $derived<ZoomBox>({ vw, vh, fw: fitted.fw, fh: fitted.fh, max: maxScale(fitted.fw, bestW) });
  const zoomed = $derived(isZoomed(view));

  function load(url: string, next: Level, onFail?: () => void) {
    const pre = new Image();
    pre.onload = () => {
      // Never downgrade (e.g. a slow large version finishing after the full one).
      if (next === 'large' && level === 'full') return;
      src = url;
      level = next;
      natW = pre.naturalWidth;
      if (next === 'full') loadingFull = false;
    };
    pre.onerror = () => onFail?.();
    pre.src = url;
  }

  onMount(() => {
    load(largeUrl(img), 'large');
    const ro = new ResizeObserver(() => {
      vw = stage.clientWidth;
      vh = stage.clientHeight;
    });
    ro.observe(stage);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('gesturestart', onGestureStart);
    stage.addEventListener('gesturechange', onGestureChange);
    stage.addEventListener('gestureend', onGestureEnd);
    app.lightboxKeys = onKey;
    return () => {
      ro.disconnect();
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('gesturestart', onGestureStart);
      stage.removeEventListener('gesturechange', onGestureChange);
      stage.removeEventListener('gestureend', onGestureEnd);
      if (app.lightboxKeys === onKey) app.lightboxKeys = null;
      clearTimeout(heldTimer);
    };
  });

  // Swap in the full-resolution version once the screen out-resolves the shown image.
  $effect(() => {
    if (!fullOk || fullFailed || loadingFull || level !== 'large') return;
    if (!needsSharper(view, box, natW, devicePixelRatio || 1)) return;
    loadingFull = true;
    load(full!, 'full', () => {
      fullFailed = true;
      loadingFull = false;
    });
  });

  // Keep the view valid when the viewport or the maximum scale changes.
  $effect(() => {
    const c = clampView(view, box);
    if (c.s !== view.s || c.x !== view.x || c.y !== view.y) view = c;
  });

  let animTimer: ReturnType<typeof setTimeout> | undefined;
  function set(v: ZoomView, animated: boolean) {
    animate = animated;
    clearTimeout(animTimer);
    if (animated) animTimer = setTimeout(() => (animate = false), 260);
    view = v;
  }

  /** Point relative to the stage centre. */
  function rel(clientX: number, clientY: number): [number, number] {
    const r = stage.getBoundingClientRect();
    return [clientX - r.left - r.width / 2, clientY - r.top - r.height / 2];
  }

  function zoomIn() {
    set(zoomBy(view, box, STEP_FACTOR), true);
  }
  function zoomOut() {
    set(zoomBy(view, box, 1 / STEP_FACTOR), true);
  }
  function reset() {
    set(IDENTITY, true);
  }

  function onKey(key: string): boolean {
    const step = 0.15;
    switch (key) {
      case '+':
      case '=':
        zoomIn();
        return true;
      case '-':
      case '_':
        if (!zoomed) return false;
        zoomOut();
        return true;
      case '0':
        if (!zoomed) return false;
        reset();
        return true;
      case 'Escape':
        if (!zoomed) return false;
        reset();
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!zoomed) return false;
        const dx = key === 'ArrowLeft' ? 1 : key === 'ArrowRight' ? -1 : 0;
        const dy = key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : 0;
        set(panBy(view, box, dx * step * vw, dy * step * vh), true);
        return true;
      }
    }
    return false;
  }

  // --- Pointer gestures: one pointer drags (when zoomed), two pointers pinch and pan. ---
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- gesture bookkeeping, deliberately not reactive
  const pointers = new Map<number, [number, number]>();
  let gesture:
    | { kind: 'drag'; start: [number, number]; v0: ZoomView; moved: boolean; touch: boolean }
    | { kind: 'pinch'; p0: [number, number]; d0: number; v0: ZoomView }
    | null = null;
  let suppressClick = false;

  function startGesture(touch: boolean) {
    const pts = [...pointers.values()];
    if (pts.length >= 2) {
      const [a, b] = pts;
      gesture = {
        kind: 'pinch',
        p0: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        d0: Math.hypot(a[0] - b[0], a[1] - b[1]),
        v0: view,
      };
    } else if (pts.length === 1) {
      gesture = { kind: 'drag', start: pts[0], v0: view, moved: false, touch };
    } else gesture = null;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pointers.set(e.pointerId, rel(e.clientX, e.clientY));
    stage.setPointerCapture?.(e.pointerId);
    animate = false;
    const wasMoved = gesture?.kind === 'pinch' || (gesture?.kind === 'drag' && gesture.moved);
    startGesture(e.pointerType === 'touch');
    if (wasMoved && gesture?.kind === 'drag') gesture.moved = true;
  }

  function onPointerMove(e: PointerEvent) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const p = rel(e.clientX, e.clientY);
    pointers.set(e.pointerId, p);
    if (gesture.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      view = pinch(
        gesture.v0,
        box,
        gesture.p0,
        gesture.d0,
        [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        Math.hypot(a[0] - b[0], a[1] - b[1]),
      );
      return;
    }
    const dx = p[0] - gesture.start[0];
    const dy = p[1] - gesture.start[1];
    if (!gesture.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) gesture.moved = true;
    if (gesture.moved && isZoomed(gesture.v0)) {
      dragging = true;
      view = panBy(gesture.v0, box, dx, dy);
    }
  }

  function onPointerUp(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    const g = gesture;
    const p = pointers.get(e.pointerId)!;
    pointers.delete(e.pointerId);
    if (g?.kind === 'pinch') {
      // Continue as a drag with the remaining finger; the lift must not count as a tap.
      startGesture(true);
      if (gesture?.kind === 'drag') gesture.moved = true;
      suppressClick = true;
      return;
    }
    gesture = null;
    dragging = false;
    if (!g || e.type === 'pointercancel') return;
    if (g.moved) {
      suppressClick = true;
      // Horizontal swipe on an unzoomed photo (touch) steps to the previous/next photo.
      const dx = p[0] - g.start[0];
      const dy = p[1] - g.start[1];
      if (g.touch && !isZoomed(g.v0) && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) app.step(dx < 0 ? 1 : -1);
    }
  }

  function onClick(e: MouseEvent) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const [px, py] = rel(e.clientX, e.clientY);
    if (e.detail >= 2) set(IDENTITY, true);
    else if (hitsImage(view, box, px, py)) set(toggleAt(view, box, px, py), true);
    else if (zoomed) set(IDENTITY, true);
    else onBackground();
  }

  // Mouse wheel and ctrl/cmd + wheel zoom. Trackpad: pinch (ctrl + wheel) zooms, two-finger scroll pans
  // while zoomed, and a horizontal two-finger swipe steps between photos when not zoomed. The scroll toggle
  // can force plain scrolling to zoom or pan when the device is guessed wrong.
  type WheelInput = { dx: number; dy: number; ctrlKey: boolean; metaKey: boolean; p: [number, number]; now: number };
  // First event of a gesture whose device is not clear yet; applied once the classifier decides.
  let held: WheelInput | null = null;
  let heldTimer: ReturnType<typeof setTimeout> | undefined;

  function onWheel(e: WheelEvent) {
    const now = e.timeStamp || performance.now();
    const [dx, dy] = wheelPixels(e, vw || innerWidth, vh || innerHeight);
    const input: WheelInput = { dx, dy, ctrlKey: e.ctrlKey, metaKey: e.metaKey, p: rel(e.clientX, e.clientY), now };
    const device = wheelDevice.classify(e, now);
    if (!device) {
      e.preventDefault();
      held = input;
      clearTimeout(heldTimer);
      heldTimer = setTimeout(() => flushHeld(wheelDevice.timeout()), WHEEL_PENDING_MS);
      return;
    }
    flushHeld(device);
    // Let vertical scrolling through when it does nothing here (it scrolls the info panel in the narrow
    // layout), but keep horizontal swipes from triggering the browser's back/forward navigation.
    if (wheelIntent(e, device, app.wheelMode, zoomed) !== 'idle' || Math.abs(dx) > Math.abs(dy)) e.preventDefault();
    applyWheel(input, device);
  }

  function flushHeld(device: WheelDevice) {
    clearTimeout(heldTimer);
    const h = held;
    held = null;
    if (h) applyWheel(h, device);
  }

  function applyWheel(w: WheelInput, device: WheelDevice) {
    app.wheelDevice = device;
    const intent = wheelIntent(w, device, app.wheelMode, zoomed);
    if (intent === 'idle') {
      if (gesture) return;
      const dir = swipe.push(w.dx, w.dy, w.now);
      if (dir) app.step(dir);
      return;
    }
    swipe.lock(w.now);
    if (gesture) return;
    animate = false;
    if (intent === 'pan') view = panBy(view, box, -w.dx, -w.dy);
    else if (!safariPinch) view = zoomBy(view, box, wheelFactor(w.dy, device), w.p[0], w.p[1]);
  }

  // Safari (macOS) reports trackpad pinches as gesture events instead of ctrl+wheel.
  type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
  // Preventing them also stops Safari's own page zoom. While one is active, ctrl + wheel events (if any) are
  // ignored so the pinch is not applied twice.
  let gesture0: { v0: ZoomView; p: [number, number] } | null = null;
  let safariPinch = false;
  function onGestureStart(ev: Event) {
    const e = ev as GestureEvent;
    e.preventDefault();
    safariPinch = true;
    swipe.lock(e.timeStamp || performance.now());
    gesture0 = pointers.size ? null : { v0: view, p: rel(e.clientX, e.clientY) };
  }
  function onGestureChange(ev: Event) {
    const e = ev as GestureEvent;
    e.preventDefault();
    if (!gesture0 || pointers.size) return;
    animate = false;
    view = zoomTo(gesture0.v0, box, gesture0.v0.s * e.scale, gesture0.p[0], gesture0.p[1]);
  }
  function onGestureEnd(ev: Event) {
    ev.preventDefault();
    safariPinch = false;
    gesture0 = null;
  }

  const imgW = $derived(view.s * box.fw);
  const imgH = $derived(view.s * box.fh);
  const left = $derived(vw / 2 + view.x - imgW / 2);
  const top = $derived(vh / 2 + view.y - imgH / 2);
  const pct = $derived(Math.round((view.s * box.fw * (devicePixelRatio || 1) * 100) / Math.max(1, bestW)));
  const fullTooBig = !!full && !fullOk;
</script>

<div
  bind:this={stage}
  class="zstage"
  class:zoomed
  class:dragging
  data-testid="zoom-stage"
  data-scale={view.s.toFixed(2)}
  data-level={level}
  role="presentation"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onclick={onClick}
>
  {#if box.fw > 0}
    <img
      class="zimg"
      class:thumb={level === 'thumb'}
      class:anim={animate}
      {src}
      alt={rec.title}
      draggable="false"
      data-testid="zoom-img"
      style:width="{imgW}px"
      style:height="{imgH}px"
      style:transform="translate({left}px, {top}px)"
    />
  {/if}
</div>

<div class="zbar" role="toolbar" aria-label={t.zoomToolbar}>
  <button onclick={zoomOut} disabled={!zoomed} aria-label={t.zoomOut} title="{t.zoomOut} (−)">−</button>
  <button onclick={zoomIn} disabled={view.s >= box.max - 0.001} aria-label={t.zoomIn} title="{t.zoomIn} (+)">+</button>
  <button onclick={reset} disabled={!zoomed} aria-label={t.zoomReset} title="{t.zoomReset} (0)">⟲</button>
  <span class="zinfo" data-testid="zoom-info" title={zoomed ? t.zoomedHint : t.zoomHint}>
    {#if loadingFull}
      {t.zoomLoadingFull}
    {:else if zoomed}
      {Math.min(pct, 999)}%{level === 'full' ? ` · ${t.zoomFull}` : !full ? ` · ${t.zoomLargest}` : ''}
    {:else}
      {t.zoomHint}
    {/if}
  </span>
  {#if zoomed && fullTooBig}<span class="zinfo">· {t.zoomTooBig}</span>{/if}
</div>

<button
  class="wheelmode"
  onclick={() => app.setWheelMode(WHEEL_MODES[(WHEEL_MODES.indexOf(app.wheelMode) + 1) % WHEEL_MODES.length])}
  title={t.wheelModeTitle(app.wheelMode)}
  aria-label={t.wheelModeTitle(app.wheelMode)}
  data-testid="wheel-mode"
  data-mode={app.wheelMode}
>
  {t.wheelModeLabel(app.wheelMode, app.wheelDevice)}
</button>

<style>
  .zstage {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    cursor: zoom-in;
    overscroll-behavior: contain;
  }
  .zstage.zoomed {
    touch-action: none;
    cursor: grab;
  }
  .zstage.dragging {
    cursor: grabbing;
  }
  .zimg {
    position: absolute;
    left: 0;
    top: 0;
    max-width: none;
    transform-origin: 0 0;
    -webkit-user-drag: none;
  }
  .zimg.thumb {
    filter: blur(1px);
  }
  .zimg.anim {
    transition:
      width 0.22s ease-out,
      height 0.22s ease-out,
      transform 0.22s ease-out;
  }
  .zbar {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: 18px;
    background: rgb(0 0 0 / 0.55);
    color: #ddd;
    font-size: 12px;
    white-space: nowrap;
  }
  .zbar button {
    all: unset;
    width: 28px;
    height: 28px;
    line-height: 28px;
    text-align: center;
    border-radius: 50%;
    font-size: 18px;
    cursor: pointer;
    color: #fff;
  }
  .zbar button:hover:not(:disabled) {
    background: rgb(255 255 255 / 0.15);
  }
  .zbar button:focus-visible {
    outline: 2px solid var(--accent);
  }
  .zbar button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .zbar,
  .wheelmode {
    opacity: 0.65;
    transition: opacity 0.15s;
  }
  .zbar:hover,
  .zbar:focus-within,
  .wheelmode:hover,
  .wheelmode:focus-visible {
    opacity: 1;
  }
  .wheelmode {
    position: absolute;
    right: 10px;
    top: 10px;
    font-size: 11px;
    padding: 4px 9px;
    border: 0;
    border-radius: 12px;
    background: rgb(0 0 0 / 0.55);
    color: #ddd;
    cursor: pointer;
  }
  .wheelmode:focus-visible {
    outline: 2px solid var(--accent);
  }
  @media (hover: none) and (pointer: coarse) {
    .wheelmode {
      display: none;
    }
  }
  .zinfo {
    padding: 0 4px;
    color: #bbb;
  }
</style>
