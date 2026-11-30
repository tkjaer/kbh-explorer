<script lang="ts">
  import { YEAR_MAX, YEAR_MIN, type DecadeBucket } from '../core/filter.ts';
  import { t } from '../lib/strings.ts';

  interface Props {
    value: [number, number] | null;
    histogram: DecadeBucket[];
    onchange: (v: [number, number] | null) => void;
  }
  let { value, histogram, onchange }: Props = $props();

  let lo = $derived(value?.[0] ?? YEAR_MIN);
  let hi = $derived(value?.[1] ?? YEAR_MAX);
  const max = $derived(Math.max(1, ...histogram.map((b) => b.count)));

  function emit(a: number, b: number) {
    if (a > b) [a, b] = [b, a];
    onchange(a <= YEAR_MIN && b >= YEAR_MAX ? null : [a, b]);
  }
  const label = (y: number, edge: 'lo' | 'hi') =>
    edge === 'lo' && y <= YEAR_MIN ? `≤${YEAR_MIN}` : edge === 'hi' && y >= YEAR_MAX ? 'now' : String(y);
</script>

<div class="yr">
  <div class="head">
    <span>{t.years}</span>
    <span class="val" data-testid="year-label">{value ? `${label(lo, 'lo')} – ${label(hi, 'hi')}` : t.yearsAll}</span>
  </div>
  <div class="hist" aria-hidden="true">
    {#each histogram as b (b.decade)}
      <button
        class="bar"
        class:in={b.decade + 9 >= lo && b.decade <= hi}
        style:height="{Math.max(b.count ? 2 : 0, (Math.sqrt(b.count) / Math.sqrt(max)) * 100)}%"
        title="{b.decade}s: {b.count.toLocaleString('da-DK')}"
        tabindex="-1"
        onclick={() => emit(b.decade, b.decade + 9)}
      ></button>
    {/each}
  </div>
  <div class="sliders">
    <input
      type="range"
      min={YEAR_MIN}
      max={YEAR_MAX}
      step="1"
      value={lo}
      aria-label="From year"
      oninput={(e) => emit(Math.min(+e.currentTarget.value, hi), hi)}
    />
    <input
      type="range"
      min={YEAR_MIN}
      max={YEAR_MAX}
      step="1"
      value={hi}
      aria-label="To year"
      oninput={(e) => emit(lo, Math.max(+e.currentTarget.value, lo))}
    />
  </div>
  {#if value}
    <div class="foot">
      <span class="muted">{t.undatedNote}</span>
      <button class="link" onclick={() => onchange(null)}>{t.yearsAll}</button>
    </div>
  {/if}
</div>

<style>
  .head {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
    font-weight: 600;
  }
  .val {
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .hist {
    display: flex;
    align-items: flex-end;
    gap: 1px;
    height: 48px;
    margin: 6px 0 0;
    padding: 0 8px;
  }
  .bar {
    all: unset;
    flex: 1;
    background: var(--border);
    border-radius: 2px 2px 0 0;
    cursor: pointer;
  }
  .bar.in {
    background: var(--accent);
  }
  .sliders {
    position: relative;
    height: 20px;
  }
  .sliders input {
    position: absolute;
    inset: 0;
    width: 100%;
    margin: 0;
    pointer-events: none;
    background: none;
    appearance: none;
  }
  .sliders input::-webkit-slider-thumb {
    pointer-events: auto;
    appearance: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--accent);
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px var(--accent);
    cursor: pointer;
  }
  .sliders input::-moz-range-thumb {
    pointer-events: auto;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--accent);
    border: 2px solid #fff;
    cursor: pointer;
  }
  .sliders::before {
    content: '';
    position: absolute;
    left: 8px;
    right: 8px;
    top: 9px;
    height: 2px;
    background: var(--border);
  }
  .foot {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
  }
  .muted {
    color: var(--muted);
  }
</style>
