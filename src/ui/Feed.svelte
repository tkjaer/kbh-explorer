<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Action } from 'svelte/action';
  import { DwellTracker, visibleFraction } from '../core/seenTracker.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';
  import PhotoCard from './PhotoCard.svelte';

  const META_H = 78;
  const GAP = 16;
  const PAD = 12;
  const OVERSCAN = 1200;
  const MAX_W = 640;
  /**
   * Browsers cap element heights (~33M px in Chrome), and 170k cards are ~90M px. The spacer therefore
   * only covers a window of the virtual layout starting at `base`; it is re-based as the user nears an
   * edge, keeping the visual position unchanged.
   */
  const WINDOW_PX = 8_000_000;
  const MARGIN_PX = 1_000_000;

  let scroller: HTMLDivElement;
  let width = $state(600);
  let height = $state(800);
  /** Virtual scroll position (in layout coordinates). */
  let scrollTop = $state(0);
  let base = $state(0);
  let programmatic = false;

  const cardW = $derived(Math.max(200, Math.min(width - PAD * 2, MAX_W)));

  const layout = $derived.by(() => {
    const res = app.results;
    const recs = app.catalog?.records ?? [];
    const off = new Float64Array(res.length + 1);
    const imgH = new Float32Array(res.length);
    let y = PAD;
    for (let p = 0; p < res.length; p++) {
      off[p] = y;
      const im = recs[res[p]].image;
      const h = Math.round(cardW * Math.min(1.4, Math.max(0.45, im.h / im.w)));
      imgH[p] = h;
      y += h + META_H + GAP;
    }
    off[res.length] = y;
    return { off, imgH, total: y };
  });

  function posAt(y: number): number {
    const off = layout.off;
    let lo = 0;
    let hi = app.results.length - 1;
    if (hi < 0) return -1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (off[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  const visible = $derived.by(() => {
    const n = app.results.length;
    if (!n) return [];
    const a = Math.max(0, posAt(scrollTop - OVERSCAN));
    const b = Math.min(n - 1, posAt(scrollTop + height + OVERSCAN));
    const out: number[] = [];
    for (let p = a; p <= b; p++) out.push(p);
    return out;
  });

  /** Sets the virtual scroll position, re-basing the window when needed. */
  function setVirtual(v: number) {
    const total = layout.total;
    const real = v - base;
    const span = Math.min(WINDOW_PX, total);
    const nearTop = base > 0 && real < MARGIN_PX;
    const nearEnd = base + span < total && real > span - MARGIN_PX - height;
    if (nearTop || nearEnd || real < 0 || real > span) {
      const nb = Math.max(0, Math.min(Math.max(0, total - WINDOW_PX), Math.round(v - WINDOW_PX / 2)));
      if (nb !== base) base = nb;
    }
    scrollTop = v;
    return v - base;
  }

  function onScroll() {
    const real = scroller.scrollTop;
    const v = base + real;
    const want = setVirtual(v);
    if (Math.abs(want - real) > 1) {
      programmatic = true;
      scroller.scrollTop = want;
    }
    if (programmatic) {
      programmatic = false;
      return;
    }
    const p = posAt(scrollTop + Math.min(height * 0.3, 220));
    const idx = app.results[p];
    if (idx !== undefined && idx !== app.currentIdx) app.select(idx, false);
  }

  function scrollToIdx(idx: number) {
    const p = app.positions[idx];
    if (p === undefined || p < 0 || !scroller) return;
    const target = Math.max(0, layout.off[p] - PAD);
    if (Math.abs(base + scroller.scrollTop - target) > 1) {
      programmatic = true;
      const real = setVirtual(target);
      scroller.scrollTop = real;
    }
  }

  $effect(() => {
    const maxBase = Math.max(0, layout.total - WINDOW_PX);
    untrack(() => {
      if (base > maxBase) base = maxBase;
    });
  });

  $effect(() => {
    const req = app.scrollRequest;
    void cardW;
    untrack(() => scrollToIdx(req.idx));
  });

  // Seen tracking: ≥60% visible for 1.5 s.
  const tracker = new DwellTracker((id) => {
    if (app.lightbox || document.hidden) return;
    const i = app.catalog?.byId.get(id);
    if (i !== undefined) app.markSeen(i);
  });
  let io: IntersectionObserver | null = null;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain bookkeeping, not reactive state
  const nodes = new Map<Element, string>();

  const observe: Action<HTMLElement, string> = (node, id) => {
    nodes.set(node, id);
    io?.observe(node);
    return {
      update(next: string) {
        tracker.remove(nodes.get(node)!);
        nodes.set(node, next);
      },
      destroy() {
        io?.unobserve(node);
        tracker.remove(nodes.get(node)!);
        nodes.delete(node);
      },
    };
  };

  onMount(() => {
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = nodes.get(e.target);
          if (!id) continue;
          const vh = e.rootBounds?.height ?? height;
          tracker.update(
            id,
            e.isIntersecting ? visibleFraction(e.intersectionRect.height, e.boundingClientRect.height, vh) : 0,
          );
        }
      },
      { root: scroller, threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    );
    for (const n of nodes.keys()) io.observe(n);
    const ro = new ResizeObserver(() => {
      width = scroller.clientWidth;
      height = scroller.clientHeight;
    });
    ro.observe(scroller);
    const onVis = () => {
      tracker.clear();
      if (!document.hidden && io)
        for (const n of nodes.keys()) {
          io.unobserve(n);
          io.observe(n);
        }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io?.disconnect();
      ro.disconnect();
      tracker.clear();
      document.removeEventListener('visibilitychange', onVis);
    };
  });
</script>

<div class="feed" bind:this={scroller} onscroll={onScroll} data-testid="feed">
  {#if app.catalog && !app.results.length}
    <p class="empty">{t.noResults}</p>
  {/if}
  <div class="spacer" style:height="{Math.max(0, Math.min(WINDOW_PX, layout.total - base)) + height * 0.7}px">
    {#each visible as p (app.results[p])}
      {@const idx = app.results[p]}
      {@const _v = app.userVersion}
      <PhotoCard
        rec={app.catalog!.records[idx]}
        {idx}
        top={layout.off[p] - base}
        left={(width - cardW) / 2}
        width={cardW}
        imgHeight={layout.imgH[p]}
        height={layout.imgH[p] + META_H}
        seen={_v >= 0 && app.seenFlags[idx] === 1}
        starred={_v >= 0 && app.starFlags[idx] === 1}
        {observe}
      />
    {/each}
  </div>
</div>

<style>
  .feed {
    overflow-y: auto;
    height: 100%;
    position: relative;
    overscroll-behavior: contain;
  }
  .spacer {
    position: relative;
  }
  .empty {
    padding: 2rem;
    text-align: center;
    color: var(--muted);
  }
</style>
